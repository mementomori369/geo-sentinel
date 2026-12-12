#import <Foundation/Foundation.h>
#import <CoreLocation/CoreLocation.h>
#import <AppKit/AppKit.h>
#import <math.h>

@interface GeoLocatorDelegate : NSObject <CLLocationManagerDelegate>
@property (nonatomic, strong) CLLocationManager *manager;
@property (nonatomic, copy) NSString *outPath;
@property (nonatomic, assign) BOOL finished;
@property (nonatomic, strong) CLLocation *bestLocation;
@property (nonatomic, strong) NSTimer *refineTimer;
@property (nonatomic, strong) NSTimer *hardTimeoutTimer;
- (instancetype)initWithOutPath:(NSString *)outPath;
- (void)start;
@end

@implementation GeoLocatorDelegate

- (instancetype)initWithOutPath:(NSString *)outPath {
    self = [super init];
    if (self) {
        _outPath = [outPath copy];
        _finished = NO;
        _manager = [[CLLocationManager alloc] init];
        _manager.delegate = self;
        _manager.desiredAccuracy = kCLLocationAccuracyBest;
        _manager.distanceFilter = kCLDistanceFilterNone;
    }
    return self;
}

- (CLAuthorizationStatus)currentAuthStatus {
    if (@available(macOS 11.0, *)) {
        return self.manager.authorizationStatus;
    }
    return [CLLocationManager authorizationStatus];
}

- (void)start {
    if (![CLLocationManager locationServicesEnabled]) {
        [self finishWithPayload:@{
            @"ok": @NO,
            @"code": @"services_disabled",
            @"error": @"macOSの位置情報サービスがOFFになっています（システム設定でONにしてください）"
        }];
        return;
    }

    CLAuthorizationStatus status = [self currentAuthStatus];
    if (status == kCLAuthorizationStatusDenied) {
        [self finishWithPayload:@{
            @"ok": @NO,
            @"code": @"denied",
            @"error": @"「GEO-SENTINEL 現在地測位」の位置情報アクセスが拒否されています"
        }];
        return;
    }
    if (status == kCLAuthorizationStatusRestricted) {
        [self finishWithPayload:@{
            @"ok": @NO,
            @"code": @"restricted",
            @"error": @"位置情報サービスがシステムにより制限されています"
        }];
        return;
    }

    NSTimeInterval waitSec = (status == kCLAuthorizationStatusNotDetermined) ? 30.0 : 12.0;
    __weak typeof(self) weakSelf = self;
    self.hardTimeoutTimer = [NSTimer scheduledTimerWithTimeInterval:waitSec repeats:NO block:^(NSTimer * _Nonnull timer) {
        GeoLocatorDelegate *strongSelf = weakSelf;
        if (!strongSelf || strongSelf.finished) return;
        if (strongSelf.bestLocation != nil) {
            [strongSelf emitLocation:strongSelf.bestLocation];
            return;
        }
        CLAuthorizationStatus st = [strongSelf currentAuthStatus];
        if (st == kCLAuthorizationStatusNotDetermined) {
            [strongSelf finishWithPayload:@{
                @"ok": @NO,
                @"code": @"permission_timeout",
                @"error": @"macOS位置情報の許可待ちがタイムアウトしました（システム設定で許可してください）"
            }];
        } else if (st == kCLAuthorizationStatusDenied) {
            [strongSelf finishWithPayload:@{
                @"ok": @NO,
                @"code": @"denied",
                @"error": @"位置情報の利用が拒否されました"
            }];
        } else {
            [strongSelf finishWithPayload:@{
                @"ok": @NO,
                @"code": @"timeout",
                @"error": @"CoreLocation測位がタイムアウトしました（MacのWi-FiがONか確認してください）"
            }];
        }
    }];

    if (status == kCLAuthorizationStatusNotDetermined) {
        [[NSApplication sharedApplication] activateIgnoringOtherApps:YES];
        if (@available(macOS 10.15, *)) {
            [self.manager requestWhenInUseAuthorization];
        }
    }
    [self.manager startUpdatingLocation];
}

- (void)handleAuthStatus:(CLAuthorizationStatus)status {
    if (self.finished) return;
    if (status == kCLAuthorizationStatusDenied) {
        [self finishWithPayload:@{
            @"ok": @NO,
            @"code": @"denied",
            @"error": @"位置情報の利用が拒否されました"
        }];
        return;
    }
    if (status == kCLAuthorizationStatusRestricted) {
        [self finishWithPayload:@{
            @"ok": @NO,
            @"code": @"restricted",
            @"error": @"位置情報サービスが制限されています"
        }];
        return;
    }
    if (status != kCLAuthorizationStatusNotDetermined) {
        [self.manager startUpdatingLocation];
    }
}

- (void)locationManagerDidChangeAuthorization:(CLLocationManager *)manager {
    [self handleAuthStatus:[self currentAuthStatus]];
}

- (void)locationManager:(CLLocationManager *)manager didChangeAuthorizationStatus:(CLAuthorizationStatus)status {
    [self handleAuthStatus:status];
}

- (void)locationManager:(CLLocationManager *)manager didUpdateLocations:(NSArray<CLLocation *> *)locations {
    if (self.finished) return;
    for (CLLocation *loc in locations) {
        if (loc.horizontalAccuracy < 0) continue;
        if (fabs([loc.timestamp timeIntervalSinceNow]) > 180.0) continue;

        if (self.bestLocation == nil || loc.horizontalAccuracy <= (self.bestLocation.horizontalAccuracy + 5.0)) {
            self.bestLocation = loc;
        }
        if (loc.horizontalAccuracy <= 150.0) {
            [self emitLocation:loc];
            return;
        }
    }

    if (self.bestLocation != nil && self.refineTimer == nil) {
        __weak typeof(self) weakSelf = self;
        self.refineTimer = [NSTimer scheduledTimerWithTimeInterval:2.5 repeats:NO block:^(NSTimer * _Nonnull timer) {
            GeoLocatorDelegate *strongSelf = weakSelf;
            if (!strongSelf || strongSelf.finished || strongSelf.bestLocation == nil) return;
            [strongSelf emitLocation:strongSelf.bestLocation];
        }];
    }
}

- (void)locationManager:(CLLocationManager *)manager didFailWithError:(NSError *)error {
    if (self.finished) return;
    if ([error.domain isEqualToString:kCLErrorDomain] && error.code == kCLErrorDenied) {
        [self finishWithPayload:@{
            @"ok": @NO,
            @"code": @"denied",
            @"error": @"位置情報の利用が拒否されました"
        }];
    }
}

- (void)emitLocation:(CLLocation *)loc {
    NSMutableDictionary *dict = [@{
        @"ok": @YES,
        @"lat": @(loc.coordinate.latitude),
        @"lng": @(loc.coordinate.longitude),
        @"accuracy": @(round(loc.horizontalAccuracy * 10.0) / 10.0),
        @"source": @"macos-corelocation"
    } mutableCopy];
    if (loc.verticalAccuracy >= 0) {
        dict[@"altitude"] = @(round(loc.altitude * 10.0) / 10.0);
    }
    [self finishWithPayload:dict];
}

- (void)finishWithPayload:(NSDictionary *)payload {
    if (self.finished) return;
    self.finished = YES;
    [self.refineTimer invalidate];
    [self.hardTimeoutTimer invalidate];
    [self.manager stopUpdatingLocation];

    NSError *jsonErr = nil;
    NSData *data = [NSJSONSerialization dataWithJSONObject:payload options:0 error:&jsonErr];
    if (data && !jsonErr) {
        NSString *str = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        if (str) {
            if (self.outPath.length > 0) {
                [str writeToFile:self.outPath atomically:YES encoding:NSUTF8StringEncoding error:nil];
            }
            printf("%s\n", [str UTF8String]);
            fflush(stdout);
        }
    }
    exit(0);
}

@end

int main(int argc, const char * argv[]) {
    @autoreleasepool {
        NSString *outFile = (argc > 1) ? [NSString stringWithUTF8String:argv[1]] : nil;
        NSApplication *app = [NSApplication sharedApplication];
        [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
        GeoLocatorDelegate *locator = [[GeoLocatorDelegate alloc] initWithOutPath:outFile];
        dispatch_async(dispatch_get_main_queue(), ^{
            [locator start];
        });
        [app run];
    }
    return 0;
}

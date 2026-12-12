import Foundation
import CoreLocation
import AppKit

final class GeoLocatorDelegate: NSObject, CLLocationManagerDelegate {
    let manager = CLLocationManager()
    let outPath: String?
    var finished = false
    var bestLocation: CLLocation?
    var refineTimer: Timer?
    var hardTimeoutTimer: Timer?

    init(outPath: String?) {
        self.outPath = outPath
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
    }

    func start() {
        if !CLLocationManager.locationServicesEnabled() {
            finish(payload: [
                "ok": false,
                "code": "services_disabled",
                "error": "macOSの位置情報サービスが無効になっています"
            ])
            return
        }

        let status = currentAuthStatus()
        if status == .denied {
            finish(payload: [
                "ok": false,
                "code": "denied",
                "error": "GEO-SENTINEL Locatorの位置情報アクセスが拒否されています"
            ])
            return
        }
        if status == .restricted {
            finish(payload: [
                "ok": false,
                "code": "restricted",
                "error": "位置情報サービスがシステム制限されています"
            ])
            return
        }

        let waitSec: TimeInterval = (status == .notDetermined) ? 28.0 : 12.0
        hardTimeoutTimer = Timer.scheduledTimer(withTimeInterval: waitSec, repeats: false) { [weak self] _ in
            guard let self = self else { return }
            if let loc = self.bestLocation {
                self.emitLocation(loc)
            } else {
                let st = self.currentAuthStatus()
                if st == .notDetermined {
                    self.finish(payload: [
                        "ok": false,
                        "code": "permission_timeout",
                        "error": "位置情報の許可ダイアログ応答がタイムアウトしました"
                    ])
                } else if st == .denied {
                    self.finish(payload: [
                        "ok": false,
                        "code": "denied",
                        "error": "位置情報の利用が拒否されました"
                    ])
                } else {
                    self.finish(payload: [
                        "ok": false,
                        "code": "timeout",
                        "error": "macOS CoreLocation測位がタイムアウトしました（Wi-FiがONか確認してください）"
                    ])
                }
            }
        }

        if status == .notDetermined {
            if #available(macOS 10.15, *) {
                manager.requestWhenInUseAuthorization()
            }
        }
        manager.startUpdatingLocation()
    }

    private func currentAuthStatus() -> CLAuthorizationStatus {
        if #available(macOS 11.0, *) {
            return manager.authorizationStatus
        } else {
            return CLLocationManager.authorizationStatus()
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        handleAuthChange(currentAuthStatus())
    }

    func locationManager(_ manager: CLLocationManager, didChangeAuthorization status: CLAuthorizationStatus) {
        handleAuthChange(status)
    }

    private func handleAuthChange(_ status: CLAuthorizationStatus) {
        if finished { return }
        if status == .denied {
            finish(payload: [
                "ok": false,
                "code": "denied",
                "error": "位置情報の利用が拒否されました"
            ])
            return
        }
        if status == .restricted {
            finish(payload: [
                "ok": false,
                "code": "restricted",
                "error": "位置情報サービスが制限されています"
            ])
            return
        }
        if status != .notDetermined {
            // Authorized -> ensure location updates are actively running
            manager.startUpdatingLocation()
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        if finished { return }
        for loc in locations {
            if loc.horizontalAccuracy < 0 { continue }
            // Ignore overly stale cached readings (> 120s old)
            if abs(loc.timestamp.timeIntervalSinceNow) > 120.0 { continue }

            if bestLocation == nil || loc.horizontalAccuracy <= (bestLocation!.horizontalAccuracy + 5.0) {
                bestLocation = loc
            }

            // High-precision Wi-Fi triangulation fix achieved (<= 100m) -> return immediately!
            if loc.horizontalAccuracy <= 100.0 {
                emitLocation(loc)
                return
            }
        }

        // Got a coarse initial fix (>100m); wait briefly up to 2.4s for a sharper fix
        if bestLocation != nil && refineTimer == nil {
            refineTimer = Timer.scheduledTimer(withTimeInterval: 2.4, repeats: false) { [weak self] _ in
                guard let self = self, let loc = self.bestLocation else { return }
                self.emitLocation(loc)
            }
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if finished { return }
        let nsErr = error as NSError
        if nsErr.domain == kCLErrorDomain && nsErr.code == CLError.denied.rawValue {
            finish(payload: [
                "ok": false,
                "code": "denied",
                "error": "位置情報の利用が拒否されました"
            ])
        }
        // For transient CLError.locationUnknown, keep waiting until timeout
    }

    private func emitLocation(_ loc: CLLocation) {
        finish(payload: [
            "ok": true,
            "lat": loc.coordinate.latitude,
            "lng": loc.coordinate.longitude,
            "accuracy": round(loc.horizontalAccuracy * 10.0) / 10.0,
            "altitude": loc.verticalAccuracy >= 0 ? round(loc.altitude * 10.0) / 10.0 : NSNull(),
            "source": "macos-corelocation"
        ])
    }

    private func finish(payload: [String: Any]) {
        if finished { return }
        finished = true
        refineTimer?.invalidate()
        hardTimeoutTimer?.invalidate()
        manager.stopUpdatingLocation()

        if let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
           let str = String(data: data, encoding: .utf8) {
            if let path = outPath, !path.isEmpty {
                try? str.write(toFile: path, atomically: true, encoding: .utf8)
            }
            print(str)
            fflush(stdout)
        }
        exit(0)
    }
}

let args = CommandLine.arguments
let outFile = args.count > 1 ? args[1] : nil

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

let locator = GeoLocatorDelegate(outPath: outFile)
DispatchQueue.main.async {
    locator.start()
}
app.run()

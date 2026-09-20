import UIKit

/// Static and dynamic facts about this device for pairing and heartbeats.
enum DeviceInfoProvider {
    /// User visible device name (e.g. "Lucas' iPad").
    static var name: String {
        return UIDevice.current.name
    }

    /// Hardware model identifier (e.g. "iPhone15,2"), falling back to the generic model name.
    static var model: String {
        var systemInfo = utsname()
        uname(&systemInfo)
        let machine = withUnsafePointer(to: &systemInfo.machine) { pointer in
            pointer.withMemoryRebound(to: CChar.self, capacity: Int(_SYS_NAMELEN)) { String(cString: $0) }
        }
        return machine.isEmpty ? UIDevice.current.model : "Apple \(machine)"
    }

    /// iOS version string.
    static var osVersion: String {
        return UIDevice.current.systemVersion
    }

    /// Battery percentage 0-100 when known.
    static var batteryLevel: Int? {
        let device = UIDevice.current
        let wasEnabled = device.isBatteryMonitoringEnabled
        device.isBatteryMonitoringEnabled = true
        defer { device.isBatteryMonitoringEnabled = wasEnabled }
        let level = device.batteryLevel
        guard level >= 0 else { return nil }
        return Int((level * 100).rounded())
    }
}

import Foundation
@testable import SaidatelaCore

/// JSON samples taken from docs/device-api.md and helpers to build states for the policy tests.
enum Fixtures {
    /// The device state sample from the "Device state" section.
    static let deviceStateJSON = """
    {
        "revision": "2026-09-16T18:22:10.000Z",
        "serverTime": "2026-09-16T19:00:00.000Z",
        "timezone": "Europe/Berlin",
        "device": {"id": "66f1", "name": "Pixel 8", "platform": "android", "childId": "66e1", "childName": "Lucas"},
        "protection": {
            "active": true,
            "disabledAt": null,
            "disabledBy": null,
            "reactivateAt": null
        },
        "restricted": true,
        "allowance": {
            "date": "2026-09-16",
            "dailyLimitSeconds": 7200,
            "extraSeconds": 600,
            "usedSeconds": 3400,
            "remainingSeconds": 4400,
            "holiday": false
        },
        "window": {"start": "08:00", "end": "21:00"},
        "config": {
            "dailyLimitMinutes": {"mon": 120, "tue": 120, "wed": 120, "thu": 120, "fri": 180, "sat": 240, "sun": 240},
            "windows": {"mon": {"start": "08:00", "end": "21:00"}, "tue": null, "wed": {"start": "08:00", "end": "21:00"}, "thu": {"start": "08:00", "end": "21:00"}, "fri": {"start": "08:00", "end": "22:00"}, "sat": {"start": "09:00", "end": "22:00"}, "sun": {"start": "09:00", "end": "21:00"}},
            "holiday": {
                "enabled": true,
                "startDate": "2026-12-20",
                "endDate": "2027-01-06",
                "dailyLimitMinutes": 300,
                "window": {"start": "09:00", "end": "22:30"}
            },
            "apps": [
                {"appId": "com.whatsapp", "policy": "allow_always"},
                {"appId": "com.zhiliaoapp.musically", "policy": "block"}
            ],
            "system": {"settingsBlocked": false, "storeBlocked": true},
            "nextDns": {"enabled": true, "code": "abc123"},\(configBonusesJSON)
            "schedules": [
                {"id": "sch_1", "name": "Homework", "days": ["mon", "tue", "wed", "thu", "fri"], "start": "15:00", "end": "17:00", "action": "allow_only", "apps": ["com.google.android.apps.classroom"]},
                {"id": "sch_2", "name": "Night", "days": ["sun"], "start": "20:00", "end": "21:00", "action": "block_all", "apps": []}
            ]
        },
        "commands": [{"id": "cmd_1", "type": "locate", "payload": {}, "createdAt": "2026-09-16T18:59:00.000Z"}],
        "allowAllAppsUntil": null\(bonusesJSON)\(guardianCodeJSON)
    }
    """

    /// The `guardianCode` member of the state sample (removed to build a legacy cached state).
    static let guardianCodeJSON = """
    ,
        "guardianCode": {"secret": "MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTI", "digits": 8, "periodSeconds": 60, "toleranceSteps": 3}
    """

    /// The `config.bonuses` member of the state sample (removed to build a legacy cached state).
    static let configBonusesJSON = """

            "bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2},
    """

    /// The top-level `bonuses` member of the state sample (removed to build a legacy cached state).
    static let bonusesJSON = """
    ,
        "bonuses": {"count": 5, "period": "month", "minutes": 30, "maxPerDay": 2, "periodStart": "2026-09-01", "periodEnd": "2026-09-30", "usedInPeriod": 3, "usedToday": 1, "remaining": 2, "availableToday": 1}
    """

    /// The pairing response sample.
    static let pairResponseJSON = """
    {"deviceToken": "abc", "state": \(deviceStateJSON)}
    """

    /// The events request sample.
    static let eventsJSON = """
    {
        "events": [
            {"type": "wifi_connected", "at": "2026-09-16T18:00:00.000Z", "data": {"ssid": "Home"}},
            {"type": "vpn_connected", "at": "2026-09-16T18:05:00.000Z", "data": {"name": "ProtonVPN"}},
            {"type": "protection_disabled", "at": "2026-09-16T18:10:00.000Z", "data": {"method": "code", "reactivateAt": "2026-09-16T19:10:00.000Z"}},
            {"type": "protection_enabled", "at": "2026-09-16T19:10:00.000Z", "data": {"method": "auto"}}
        ]
    }
    """

    /// Decodes the sample state.
    static func state() throws -> DeviceState {
        return try JSONCoding.decoder.decode(DeviceState.self, from: Data(deviceStateJSON.utf8))
    }

    /// Berlin clock used throughout the tests.
    static let clock = FamilyClock(identifier: "Europe/Berlin")

    /// Instant on 2026-09-16 (a Wednesday) at the given Berlin clock time.
    static func berlin(_ time: String) -> Date {
        return berlin("2026-09-16", time)
    }

    /// Instant on the given local date at the given Berlin clock time.
    static func berlin(_ date: String, _ time: String) -> Date {
        guard let local = LocalDate(string: date), let clockTime = ClockTime(string: time), let value = clock.date(on: local, at: clockTime) else {
            fatalError("Invalid fixture date \(date) \(time)")
        }
        return value
    }

    /// Ledger that matches the server sample (nothing consumed locally since the sync).
    static func ledger(for state: DeviceState, used: Int = 0) -> UsageLedger {
        return UsageLedger(date: state.allowance.date, usedSeconds: used).synced(with: state.allowance)
    }
}

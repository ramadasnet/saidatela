package com.saidatela.app.domain

import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import com.saidatela.app.data.model.Allowance
import com.saidatela.app.data.model.AppPolicy
import com.saidatela.app.data.model.DeviceConfig
import com.saidatela.app.data.model.DeviceState
import com.saidatela.app.data.model.LocationSchedule
import com.saidatela.app.data.model.ProtectionState
import com.saidatela.app.data.model.Schedule
import com.saidatela.app.data.model.SystemPolicy
import com.saidatela.app.data.model.TimeWindow
import org.junit.Test

/** Enforcement precedence from docs/device-api.md, checked against the pure PolicyEngine. */
class PolicyEngineTest {

    private val engine = PolicyEngine()
    private val zone = ZoneId.of("Europe/Berlin")

    /** Wednesday 2026-09-16 at 15:30 Berlin time (inside the default 08:00-21:00 window). */
    private val wednesdayAfternoon: ZonedDateTime = ZonedDateTime.of(2026, 9, 16, 15, 30, 0, 0, zone)

    private val window = TimeWindow("08:00", "21:00")

    /** Baseline state: protection active, 2 h limit, WhatsApp always allowed, TikTok blocked, store blocked. */
    private fun state(
        protectionActive: Boolean = true,
        schedules: List<Schedule> = emptyList(),
        system: SystemPolicy = SystemPolicy(settingsBlocked = false, storeBlocked = true)
    ): DeviceState = DeviceState(
        timezone = "Europe/Berlin",
        protection = ProtectionState(active = protectionActive),
        allowance = Allowance(date = "2026-09-16", dailyLimitSeconds = 7200, extraSeconds = 0, usedSeconds = 0, remainingSeconds = 7200),
        window = window,
        config = DeviceConfig(
            apps = listOf(AppPolicy("com.whatsapp", AppPolicy.ALLOW_ALWAYS), AppPolicy("com.tiktok", AppPolicy.BLOCK)),
            system = system,
            schedules = schedules
        )
    )

    /** Builds the engine input for a package. */
    private fun input(state: DeviceState, pkg: String, remaining: Int? = 7200, now: ZonedDateTime = wednesdayAfternoon, window: TimeWindow? = this.window): PolicyInput = PolicyInput(
        state = state,
        now = now,
        packageName = pkg,
        remainingSeconds = remaining,
        window = window,
        ownPackage = "com.saidatela.app",
        launcherPackages = setOf("com.google.android.apps.nexuslauncher")
    )

    @Test
    fun `manual block blocks everything until forceBlockedUntil, then the cached rules apply offline`() {
        // 15:30 Berlin is 13:30 UTC.
        val blocked = state().copy(forceBlocked = true, forceBlockedUntil = "2026-09-16T14:00:00Z")
        assertEquals(Decision.Block(BlockReason.MANUAL_BLOCK), engine.evaluate(input(blocked, "com.whatsapp")))
        assertEquals(BlockReason.MANUAL_BLOCK, engine.isDeviceBlocked(blocked, wednesdayAfternoon, window))
        val later = wednesdayAfternoon.plusMinutes(30)
        assertEquals(Decision.Allow(countsUsage = false), engine.evaluate(input(blocked, "com.whatsapp", now = later)))
        assertEquals(null, engine.isDeviceBlocked(blocked, later, window))

        // Without an end the block stays, and a paused protection still enforces nothing.
        val indefinite = state().copy(forceBlocked = true)
        assertEquals(Decision.Block(BlockReason.MANUAL_BLOCK), engine.evaluate(input(indefinite, "com.example.game", now = later)))
        val paused = state(protectionActive = false).copy(forceBlocked = true)
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(paused, "com.example.game")))
    }

    @Test
    fun `protection disabled enforces nothing but still counts usage`() {
        val decision = engine.evaluate(input(state(protectionActive = false), "com.tiktok", remaining = 0))
        assertEquals(Decision.Allow(countsUsage = true), decision)
    }

    @Test
    fun `protection disabled does not count allow_always apps`() {
        val decision = engine.evaluate(input(state(protectionActive = false), "com.whatsapp"))
        assertEquals(Decision.Allow(countsUsage = false), decision)
    }

    @Test
    fun `outside the window everything is blocked including allow_always apps`() {
        val night = ZonedDateTime.of(2026, 9, 16, 22, 30, 0, 0, zone)
        val decision = engine.evaluate(input(state(), "com.whatsapp", now = night))
        assertEquals(Decision.Block(BlockReason.OUTSIDE_WINDOW), decision)
    }

    @Test
    fun `null window means unrestricted time of day`() {
        val night = ZonedDateTime.of(2026, 9, 16, 23, 30, 0, 0, zone)
        val decision = engine.evaluate(input(state(), "com.example.game", now = night, window = null))
        assertEquals(Decision.Allow(countsUsage = true), decision)
    }

    @Test
    fun `location rule fails closed without usable proof but keeps always allowed apps and the daily limit`() {
        val rule = LocationSchedule("geo", "Guitar", listOf("wed"), "15:00", "16:00", 52.5, 13.4, 150)
        val base = state()
        val configured = base.copy(config = base.config.copy(locationSchedules = listOf(rule)))
        val normal = input(configured, "com.example.game")
        val inside = LocationFix(52.5, 13.4, 10.0, wednesdayAfternoon.toInstant())
        val blocked = Decision.Block(BlockReason.SCHEDULE)
        assertEquals(blocked, engine.evaluate(normal))
        assertEquals(blocked, engine.evaluate(normal.copy(locationFix = inside.copy(latitude = 52.51))))
        assertEquals(blocked, engine.evaluate(normal.copy(locationFix = inside.copy(accuracyMeters = 80.0))))
        assertEquals(blocked, engine.evaluate(normal.copy(locationFix = inside.copy(at = inside.at.minusSeconds(60)))))
        assertEquals(blocked, engine.evaluate(normal.copy(state = configured.copy(config = configured.config.copy(privacyMode = true)), locationFix = inside)))
        assertEquals(Decision.Allow(countsUsage = false), engine.evaluate(input(configured, "com.whatsapp", remaining = 0)))
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(normal.copy(locationFix = inside)))
        assertEquals(Decision.Block(BlockReason.TIME_UP), engine.evaluate(normal.copy(locationFix = inside, remainingSeconds = 0)))
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(normal.copy(now = wednesdayAfternoon.plusMinutes(30))))
    }

    @Test
    fun `block_all schedule blocks every app even allow_always ones`() {
        val schedule = Schedule(id = "s1", name = "Homework", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.BLOCK_ALL)
        val decision = engine.evaluate(input(state(schedules = listOf(schedule)), "com.whatsapp"))
        assertEquals(Decision.Block(BlockReason.SCHEDULE), decision)
    }

    @Test
    fun `block_all schedule on another weekday does not apply`() {
        val schedule = Schedule(id = "s1", days = listOf("sun"), start = "15:00", end = "17:00", action = Schedule.BLOCK_ALL)
        val decision = engine.evaluate(input(state(schedules = listOf(schedule)), "com.example.game"))
        assertEquals(Decision.Allow(countsUsage = true), decision)
    }

    @Test
    fun `blocked app policy wins over allow_only schedules listing it`() {
        val schedule = Schedule(id = "s1", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.ALLOW_ONLY, apps = listOf("com.tiktok"))
        val decision = engine.evaluate(input(state(schedules = listOf(schedule)), "com.tiktok"))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), decision)
    }

    @Test
    fun `allow_only schedule blocks apps not in its list`() {
        val schedule = Schedule(id = "s1", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.ALLOW_ONLY, apps = listOf("com.google.android.apps.classroom"))
        assertEquals(Decision.Block(BlockReason.SCHEDULE), engine.evaluate(input(state(schedules = listOf(schedule)), "com.example.game")))
        assertEquals(Decision.Block(BlockReason.SCHEDULE), engine.evaluate(input(state(schedules = listOf(schedule)), "com.whatsapp")))
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(state(schedules = listOf(schedule)), "com.google.android.apps.classroom")))
    }

    @Test
    fun `allow_only schedule still consumes allowance`() {
        val schedule = Schedule(id = "s1", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.ALLOW_ONLY, apps = listOf("com.google.android.apps.classroom"))
        val decision = engine.evaluate(input(state(schedules = listOf(schedule)), "com.google.android.apps.classroom", remaining = 0))
        assertEquals(Decision.Block(BlockReason.TIME_UP), decision)
    }

    @Test
    fun `settings and store blocks`() {
        val blockedBoth = state(system = SystemPolicy(settingsBlocked = true, storeBlocked = true))
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), engine.evaluate(input(blockedBoth, "com.android.settings")))
        assertEquals(Decision.Block(BlockReason.STORE_BLOCKED), engine.evaluate(input(blockedBoth, "com.android.vending")))
        assertEquals(Decision.Block(BlockReason.STORE_BLOCKED), engine.evaluate(input(blockedBoth, "com.sec.android.app.samsungapps")))

        val settingsAllowed = state(system = SystemPolicy(settingsBlocked = false, storeBlocked = false))
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(settingsAllowed, "com.android.settings")))
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(settingsAllowed, "com.android.vending")))
    }

    @Test
    fun `allowance exhausted blocks everything except allow_always apps`() {
        assertEquals(Decision.Block(BlockReason.TIME_UP), engine.evaluate(input(state(), "com.example.game", remaining = 0)))
        assertEquals(Decision.Allow(countsUsage = false), engine.evaluate(input(state(), "com.whatsapp", remaining = 0)))
    }

    @Test
    fun `unlimited allowance never blocks for time`() {
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(state(), "com.example.game", remaining = null)))
    }

    @Test
    fun `default policy allows and counts usage, allow_always does not count`() {
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(state(), "com.example.game")))
        assertEquals(Decision.Allow(countsUsage = false), engine.evaluate(input(state(), "com.whatsapp")))
    }

    @Test
    fun `own package, launcher and system ui are never blocked nor counted`() {
        val night = ZonedDateTime.of(2026, 9, 16, 23, 0, 0, 0, zone)
        for (pkg in listOf("com.saidatela.app", "com.google.android.apps.nexuslauncher", "com.android.systemui")) {
            val decision = engine.evaluate(input(state(), pkg, remaining = 0, now = night))
            assertEquals(Decision.Allow(countsUsage = false), decision, "package $pkg")
        }
    }

    @Test
    fun `device blocked helper reports window and block_all schedule`() {
        val night = ZonedDateTime.of(2026, 9, 16, 23, 0, 0, 0, zone)
        assertEquals(BlockReason.OUTSIDE_WINDOW, engine.isDeviceBlocked(state(), night, window))
        val schedule = Schedule(id = "s1", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.BLOCK_ALL)
        assertEquals(BlockReason.SCHEDULE, engine.isDeviceBlocked(state(schedules = listOf(schedule)), wednesdayAfternoon, window))
        assertTrue(engine.isDeviceBlocked(state(), wednesdayAfternoon, window) == null)
        assertTrue(engine.isDeviceBlocked(state(protectionActive = false), night, window) == null)
    }

    @Test
    fun `allow-all lifts app blocks schedules and the store but not settings`() {
        val schedule = Schedule(id = "s1", name = "Homework", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.BLOCK_ALL)
        val open = state(system = SystemPolicy(settingsBlocked = true, storeBlocked = true), schedules = listOf(schedule)).copy(allowAllAppsUntil = "2026-09-16T21:00:00Z")
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(open, "com.tiktok")))
        assertEquals(Decision.Allow(countsUsage = true), engine.evaluate(input(open, "com.android.vending")))
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), engine.evaluate(input(open, "com.android.settings")))
        assertEquals(Decision.Block(BlockReason.TIME_UP), engine.evaluate(input(open, "com.tiktok", remaining = 0)))
        assertTrue(engine.isDeviceBlocked(open, wednesdayAfternoon, window) == null)

        val night = ZonedDateTime.of(2026, 9, 16, 22, 30, 0, 0, zone)
        assertEquals(Decision.Block(BlockReason.OUTSIDE_WINDOW), engine.evaluate(input(open, "com.tiktok", now = night)))
    }

    @Test
    fun `allow-all restores cached rules after the deadline including while offline`() {
        val schedule = Schedule(id = "s1", name = "Homework", days = listOf("wed"), start = "15:00", end = "17:00", action = Schedule.BLOCK_ALL)
        val expired = state(system = SystemPolicy(settingsBlocked = true, storeBlocked = true), schedules = listOf(schedule)).copy(allowAllAppsUntil = "2026-09-16T12:00:00Z")
        assertEquals(Decision.Block(BlockReason.SCHEDULE), engine.evaluate(input(expired, "com.tiktok")))
        // The block_all schedule outranks the system blocks (precedence 3 before 6), so check those after it ends.
        val afterSchedule = wednesdayAfternoon.withHour(18)
        assertEquals(Decision.Block(BlockReason.STORE_BLOCKED), engine.evaluate(input(expired, "com.android.vending", now = afterSchedule)))
        assertEquals(Decision.Block(BlockReason.SETTINGS_BLOCKED), engine.evaluate(input(expired, "com.android.settings", now = afterSchedule)))
        assertEquals(BlockReason.SCHEDULE, engine.isDeviceBlocked(expired, wednesdayAfternoon, window))
        assertEquals(Decision.Block(BlockReason.APP_BLOCKED), engine.evaluate(input(state().copy(allowAllAppsUntil = "not-a-date"), "com.tiktok")))
    }
}

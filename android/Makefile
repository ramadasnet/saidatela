ANDROID_HOME ?= $(HOME)/Library/Android/sdk
ADB := $(ANDROID_HOME)/platform-tools/adb
EMULATOR := $(ANDROID_HOME)/emulator/emulator
AVD ?= Pixel_API36
APP_ID := com.saidatela.app
APK := app/build/outputs/apk/debug/app-debug.apk

# The Android Gradle Plugin needs JDK 17; use the Homebrew one when installed
JDK17 := /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
ifneq ($(wildcard $(JDK17)),)
export JAVA_HOME := $(JDK17)
endif

export ANDROID_HOME

# Remove build outputs
clean:
	./gradlew clean

# Build the debug APK
build:
	./gradlew :app:assembleDebug

RELEASE_APK := app/build/outputs/apk/release/app-release.apk
RELEASE_AAB := app/build/outputs/bundle/release/app-release.aab

# Build the signed production APK (direct download) and AAB (Google Play) into dist/ (needs SDT_RELEASE_PROPERTIES or the SDT_RELEASE_* signing settings, from the environment or gradle.properties; Gradle refuses to build an unsigned or unreadable signing setup)
release:
	rm -f $(RELEASE_APK) $(RELEASE_AAB)
	SDT_API_BASE_URL=https://saidatela.com ./gradlew -PSDT_RELEASE_REQUIRE_SIGNING=true :app:assembleRelease :app:bundleRelease
	@test -f $(RELEASE_APK) || (echo "No signed release APK was built" && exit 1)
	mkdir -p dist
	cp $(RELEASE_APK) dist/saidatela-android.apk
	cp $(RELEASE_AAB) dist/saidatela-android.aab

# Build only the signed production Android App Bundle for the Google Play Store (the signing settings must point to the Play upload key) into dist/saidatela-android.aab
bundle:
	rm -f $(RELEASE_AAB)
	SDT_API_BASE_URL=https://saidatela.com ./gradlew -PSDT_RELEASE_REQUIRE_SIGNING=true :app:bundleRelease
	mkdir -p dist
	cp $(RELEASE_AAB) dist/saidatela-android.aab

# Run the JVM unit tests
test:
	./gradlew :app:testDebugUnitTest

# List the available virtual devices
avds:
	$(EMULATOR) -list-avds

# Start the emulator (AVD=name to pick another) and wait until it finished booting
emulator:
	@if $(ADB) devices | grep -q '^emulator-.*device$$'; then \
		echo "Emulator already running"; \
	else \
		$(EMULATOR) -avd $(AVD) -no-snapshot-save > /dev/null 2>&1 & \
		$(ADB) wait-for-device; \
		until [ "$$($(ADB) shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 2; done; \
	fi

# Build, start the emulator, install the debug APK and launch the app
start: build emulator
	$(ADB) install -r $(APK)
	$(ADB) shell am start -n $(APP_ID)/.ui.MainActivity

# Build, install and launch the app on a connected physical device (ANDROID_SERIAL=id when several are attached)
device: build
	$(ADB) install -r $(APK)
	$(ADB) shell am start -n $(APP_ID)/.ui.MainActivity

# Re-download the dependencies (versions are pinned in gradle/libs.versions.toml)
update:
	./gradlew --refresh-dependencies :app:dependencies -q > /dev/null

# Stop the running emulator
stop:
	$(ADB) emu kill

.PHONY: clean build release bundle test avds emulator start device stop update

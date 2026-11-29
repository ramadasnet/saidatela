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

# Build the signed production APK (needs the SDT_RELEASE_* signing settings, from the environment or gradle.properties) into dist/saidatela-android.apk
release:
	rm -f app/build/outputs/apk/release/app-release.apk
	SDT_API_BASE_URL=https://saidatela.com ./gradlew :app:assembleRelease
	@test -f app/build/outputs/apk/release/app-release.apk || (echo "No signed release APK was built: set the SDT_RELEASE_* signing settings (environment or gradle.properties)" && exit 1)
	mkdir -p dist
	cp app/build/outputs/apk/release/app-release.apk dist/saidatela-android.apk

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

.PHONY: clean build release test avds emulator start device stop update

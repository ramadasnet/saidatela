ANDROID_HOME ?= $(HOME)/Library/Android/sdk
ADB := $(ANDROID_HOME)/platform-tools/adb
EMULATOR := $(ANDROID_HOME)/emulator/emulator
AVD ?= Pixel_API36
APP_ID := net.ramadasnet.saidatela
APK := app/build/outputs/apk/debug/app-debug.apk

export ANDROID_HOME

# Remove build outputs
clean:
	./gradlew clean

# Build the debug APK
build:
	./gradlew :app:assembleDebug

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

# Stop the running emulator
stop:
	$(ADB) emu kill

.PHONY: clean build test avds emulator start stop

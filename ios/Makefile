SIMULATOR ?= iPhone 17 Pro
BUNDLE_ID := net.ramadasnet.saidatela
DERIVED_DATA := build/DerivedData
APP := $(DERIVED_DATA)/Build/Products/Debug-iphonesimulator/Saidatela.app
XCODEBUILD := xcodebuild -project Saidatela.xcodeproj -scheme Saidatela -derivedDataPath $(DERIVED_DATA)

# Remove build outputs
clean:
	rm -rf ./build

# Generate the Xcode project from project.yml
generate:
	xcodegen generate

# Build the app for the simulator (no signing)
build: generate
	$(XCODEBUILD) -destination 'platform=iOS Simulator,name=$(SIMULATOR)' build CODE_SIGNING_ALLOWED=NO

# Run the SaidatelaCore package tests and the app tests
test: generate
	cd Packages/SaidatelaCore && swift test
	$(XCODEBUILD) -destination 'platform=iOS Simulator,name=$(SIMULATOR)' test CODE_SIGNING_ALLOWED=NO

# List the available simulators
simulators:
	xcrun simctl list devices available

# Boot the simulator (SIMULATOR=name to pick another) and open the Simulator app
emulator:
	xcrun simctl boot "$(SIMULATOR)" 2>/dev/null || true
	open -a Simulator
	xcrun simctl bootstatus "$(SIMULATOR)"

# Build, boot the simulator, install the app and launch it
start: build emulator
	xcrun simctl install "$(SIMULATOR)" $(APP)
	xcrun simctl launch "$(SIMULATOR)" $(BUNDLE_ID)

# Re-resolve the Swift packages to the latest versions allowed by project.yml
update: generate
	rm -f Saidatela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved
	$(XCODEBUILD) -resolvePackageDependencies

# Shut down the simulator
stop:
	xcrun simctl shutdown "$(SIMULATOR)"

.PHONY: clean generate build test simulators emulator start stop update

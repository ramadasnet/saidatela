# Prefer iPhone 18 Pro (Xcode 27) when available, otherwise fall back to an installed simulator (override with SIMULATOR=name).
DEFAULT_SIMULATOR = $(shell xcrun simctl list devices available 2>/dev/null | awk ' \
	/^-- / { ver = 0; if ($$0 ~ /^-- iOS [0-9]/) { s = $$3; split(s, p, "."); ver = p[1]*10000 + p[2]*100 + p[3] } next } \
	ver > 0 && !/\(unavailable.*\)/ { \
		sub(/^[ \t]+/, ""); \
		if (!sub(/ \([0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9A-Fa-f]+\).*/, "")) next; \
		rank = ($$0 == "iPhone 18 Pro") ? 5 : ($$0 == "iPhone 17 Pro") ? 4 : ($$0 ~ /^iPhone .* Pro$$/) ? 3 : ($$0 ~ /^iPhone/) ? 2 : ($$0 ~ /^iPad/) ? 1 : 0; \
		if (rank > 0 && (ver > best_ver || (ver == best_ver && rank > best_rank))) { best_ver = ver; best_rank = rank; best = $$0 } \
	} \
	END { print (best != "" ? best : "iPhone 18 Pro") }')
SIMULATOR ?= $(DEFAULT_SIMULATOR)
BUNDLE_ID := com.saidatela.app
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

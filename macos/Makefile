DERIVED_DATA := build/DerivedData
APP := $(DERIVED_DATA)/Build/Products/Debug/Saidatela.app
# Signing: pass SDT_DEVELOPMENT_TEAM=<team id> (or set it in Config/Settings.xcconfig or Config/Debug.xcconfig) to sign with your Apple team.
# Without a team the app is signed ad-hoc, which cannot carry the NextDNS Network Extension entitlement, so local
# builds use Saidatela.local.entitlements and NextDNS is unavailable.
SDT_DEVELOPMENT_TEAM ?= $(shell sed -n 's/^[[:space:]]*SDT_DEVELOPMENT_TEAM[[:space:]]*=[[:space:]]*//p' Config/Settings.xcconfig Config/Debug.xcconfig | sed 's|[[:space:]]*//.*||' | tail -n 1)
ifeq ($(strip $(SDT_DEVELOPMENT_TEAM)),)
SIGNING := SDT_APP_ENTITLEMENTS=Saidatela/Saidatela.local.entitlements
else
SIGNING := SDT_DEVELOPMENT_TEAM=$(SDT_DEVELOPMENT_TEAM)
endif
XCODEBUILD := xcodebuild -project Saidatela.xcodeproj -scheme Saidatela -destination 'platform=macOS' -derivedDataPath $(DERIVED_DATA) $(SIGNING)

# Remove build outputs
clean:
	rm -rf ./build

# Generate the Xcode project from project.yml
generate:
	xcodegen generate

# Build the app
build: generate
	$(XCODEBUILD) build

# Run the unit tests
test: generate
	$(XCODEBUILD) test

# Build and launch the app on this Mac (there is no emulator, the app runs natively)
start: build
	open $(APP)

# Re-resolve the Swift packages to the latest versions allowed by project.yml
update: generate
	rm -f Saidatela.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved
	$(XCODEBUILD) -resolvePackageDependencies

# Quit the running app
stop:
	pkill -x Saidatela || true

.PHONY: clean generate build test start stop update

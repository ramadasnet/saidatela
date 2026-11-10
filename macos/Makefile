DERIVED_DATA := build/DerivedData
APP := $(DERIVED_DATA)/Build/Products/Debug/Saidatela.app
XCODEBUILD := xcodebuild -project Saidatela.xcodeproj -scheme Saidatela -destination 'platform=macOS' -derivedDataPath $(DERIVED_DATA)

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

# Quit the running app
stop:
	pkill -x Saidatela || true

.PHONY: clean generate build test start stop

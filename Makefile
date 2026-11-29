# Runs the same target across all components that can be built on this host
# (override with COMPONENTS="web android" to pick specific ones).
COMPONENTS := web admin android
ifeq ($(OS),Windows_NT)
COMPONENTS += windows
else ifeq ($(shell uname -s),Darwin)
COMPONENTS += ios macos
endif

# Build all components
build: $(addprefix build-,$(COMPONENTS))

# Update the dependencies of all components (web also sets a new version)
update: $(addprefix update-,$(COMPONENTS))

# Run the web dev server and launch all child apps in parallel (Ctrl+C stops everything still in the foreground)
dev:
	$(MAKE) -j $(words $(COMPONENTS)) $(addprefix dev-,$(COMPONENTS))

build-%:
	$(MAKE) -C $* build

update-%:
	$(MAKE) -C $* update

dev-web:
	$(MAKE) -C web dev

dev-admin:
	$(MAKE) -C admin dev

dev-%:
	$(MAKE) -C $* start

.PHONY: build update dev

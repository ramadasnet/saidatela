# The Windows app has no emulator: the agent runs natively on Windows 10 2004+ (needs GNU make, e.g. via Git Bash or Chocolatey).
# The service must be installed with the installer; never run Saidatela.Service.exe from a terminal.
CONFIGURATION ?= Debug

# Remove build outputs
clean:
	dotnet clean Saidatela.sln -c $(CONFIGURATION)

# Build the solution
build:
	dotnet build Saidatela.sln -c $(CONFIGURATION) -warnaserror

# Run the unit tests
test:
	dotnet test -c $(CONFIGURATION)

# Check the code formatting
check:
	dotnet format Saidatela.sln --verify-no-changes

# Restore the NuGet packages (versions are pinned in the .csproj files)
update:
	dotnet restore Saidatela.sln --force-evaluate

# Build and run the per-user agent (Windows only)
start:
	dotnet run --project src/Saidatela.App -c $(CONFIGURATION)

# Build the installer (Windows only, needs Inno Setup 6 with iscc on the PATH, and a Release publish)
installer:
	dotnet publish src/Saidatela.Service -c Release -r win-x64 -o publish/win-x64
	dotnet publish src/Saidatela.App -c Release -r win-x64 -o publish/win-x64
	iscc installer/Saidatela.iss

.PHONY: clean build test check start installer update

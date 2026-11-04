import SwiftUI
import SaidatelaCore

/// First launch screen: enter the 10 character pairing code or scan the QR from the parents dashboard.
struct PairingView: View {
    @EnvironmentObject private var model: AppModel
    @StateObject private var viewModel: PairingViewModel
    @FocusState private var codeFocused: Bool

    init() {
        let services = AppModel.shared.services
        _viewModel = StateObject(wrappedValue: PairingViewModel(sync: services.sync, defaultBaseURL: services.container.settings.defaultAPIBaseURL))
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    header
                    codeField
                    if let error = viewModel.errorMessage {
                        Text(error)
                            .font(.footnote)
                            .foregroundStyle(.red)
                            .multilineTextAlignment(.center)
                    }
                    actions
                    Text("Server: \(viewModel.serverLabel)")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                .padding(24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle("Pair this device")
            .sheet(isPresented: $viewModel.showScanner) {
                QRScannerView { raw in
                    viewModel.handleScanned(raw)
                }
            }
            .onAppear {
                if let payload = model.pendingPairing {
                    viewModel.apply(payload: payload)
                    model.pendingPairing = nil
                }
            }
            .onChange(of: model.pendingPairing) { payload in
                if let payload = payload {
                    viewModel.apply(payload: payload)
                    model.pendingPairing = nil
                }
            }
        }
    }

    // MARK: - Sections

    /// Explanation.
    private var header: some View {
        VStack(spacing: 12) {
            Image(systemName: "figure.and.child.holdinghands")
                .font(.system(size: 56))
                .foregroundStyle(.tint)
            Text("Saidatela")
                .font(.largeTitle.bold())
            Text("Ask a guardian to add this device in the Saidatela dashboard and enter the 10 character code shown there, or scan its QR code.")
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }

    /// Manual code entry (auto uppercase).
    private var codeField: some View {
        TextField("ABCDEFGHJK", text: $viewModel.code)
            .font(.system(.title2, design: .monospaced))
            .multilineTextAlignment(.center)
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
            .keyboardType(.asciiCapable)
            .textContentType(.oneTimeCode)
            .focused($codeFocused)
            .padding()
            .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
            .submitLabel(.go)
            .onSubmit { Task { await pair() } }
    }

    /// Pair / scan buttons.
    private var actions: some View {
        VStack(spacing: 12) {
            Button {
                Task { await pair() }
            } label: {
                HStack {
                    if viewModel.isPairing { ProgressView().tint(.white) }
                    Text(viewModel.isPairing ? LocalizedStringKey("Pairing…") : LocalizedStringKey("Pair device"))
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(!viewModel.canPair)

            Button {
                codeFocused = false
                viewModel.showScanner = true
            } label: {
                Label("Scan QR code", systemImage: "qrcode.viewfinder")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        }
    }

    // MARK: - Actions

    /// Pairs and moves to the onboarding steps on success.
    private func pair() async {
        if await viewModel.pair() {
            model.refresh()
        }
    }
}

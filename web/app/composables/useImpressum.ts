// Countries where the Impressum is shown.
const impressumCountries = ["DE", "AT"]

// Whether the visitor IP is from a country where the Impressum is shown. Cloudflare resolves the country; it is
// read on the server and kept in the payload.
export function useImpressum() {
    const country = useState("country", () => useRequestHeader("cf-ipcountry")?.toUpperCase() ?? "")
    return computed(() => impressumCountries.includes(country.value))
}

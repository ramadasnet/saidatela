package net.ramadasnet.chapperone.data.api

import kotlinx.serialization.json.Json

/** Shared JSON configuration: tolerant to unknown fields and omits nulls when encoding optional values. */
val AppJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    encodeDefaults = true
    isLenient = true
}

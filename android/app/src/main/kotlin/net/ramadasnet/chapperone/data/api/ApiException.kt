package net.ramadasnet.chapperone.data.api

import java.io.IOException

/** Raised when the server answers with a non 2xx status. `retryAfterSeconds` is filled for 429 responses. */
class ApiException(
    val statusCode: Int,
    val statusMessage: String,
    val retryAfterSeconds: Int? = null
) : IOException("HTTP $statusCode: $statusMessage") {

    /** True when the device was revoked or unlinked by the parent. */
    val isUnauthorized: Boolean
        get() = statusCode == 401
}

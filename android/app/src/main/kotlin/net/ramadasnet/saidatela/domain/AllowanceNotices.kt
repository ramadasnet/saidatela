package net.ramadasnet.saidatela.domain

/**
 * Which allowance warnings a remaining-time reading should raise. Zero is included so a sync that
 * consumes the last of the allowance still warns while the screen is off.
 */
object AllowanceNotices {
    const val FIFTEEN_MINUTES = 15 * 60
    const val FIVE_MINUTES = 5 * 60

    /** Fifteen-minute warning, then the five-minute warning. */
    fun crossed(remainingSeconds: Int): Pair<Boolean, Boolean> {
        return (remainingSeconds in 0..FIFTEEN_MINUTES) to (remainingSeconds in 0..FIVE_MINUTES)
    }
}

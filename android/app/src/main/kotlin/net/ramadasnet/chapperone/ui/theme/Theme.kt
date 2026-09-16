package net.ramadasnet.chapperone.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** Brand colours. */
val BrandBlue = Color(0xFF1E5EFF)
val BrandBlueDark = Color(0xFF9DB6FF)
val BrandNavy = Color(0xFF101828)
val BrandGreen = Color(0xFF12B76A)
val BrandRed = Color(0xFFF04438)
val BrandAmber = Color(0xFFF79009)

private val LightColors = lightColorScheme(
    primary = BrandBlue,
    onPrimary = Color.White,
    secondary = BrandGreen,
    onSecondary = Color.White,
    error = BrandRed,
    background = Color(0xFFF7F8FC),
    surface = Color.White
)

private val DarkColors = darkColorScheme(
    primary = BrandBlueDark,
    onPrimary = BrandNavy,
    secondary = BrandGreen,
    onSecondary = BrandNavy,
    error = BrandRed,
    background = BrandNavy,
    surface = Color(0xFF1B2437)
)

/** Material 3 theme for every screen of the child app. */
@Composable
fun ChapperoneTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (darkTheme) DarkColors else LightColors, content = content)
}

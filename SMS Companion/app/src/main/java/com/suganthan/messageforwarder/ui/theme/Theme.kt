package com.suganthan.messageforwarder.ui.theme

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat

private val LightColorScheme = lightColorScheme(
    primary = LightAppColors.accent,
    onPrimary = LightAppColors.onAccent,
    primaryContainer = LightAppColors.accentSoft,
    onPrimaryContainer = LightAppColors.accent,
    secondary = LightAppColors.textSecondary,
    onSecondary = Color.White,
    secondaryContainer = LightAppColors.surfaceMuted,
    onSecondaryContainer = LightAppColors.textPrimary,
    tertiary = LightAppColors.warning,
    onTertiary = Color.White,
    tertiaryContainer = LightAppColors.warningSoft,
    onTertiaryContainer = LightAppColors.warning,
    error = LightAppColors.danger,
    onError = Color.White,
    errorContainer = LightAppColors.dangerSoft,
    onErrorContainer = Color(0xFF75201C),
    background = LightAppColors.background,
    onBackground = LightAppColors.textPrimary,
    surface = LightAppColors.surface,
    onSurface = LightAppColors.textPrimary,
    surfaceVariant = LightAppColors.surfaceMuted,
    onSurfaceVariant = LightAppColors.textSecondary,
    outline = LightAppColors.borderStrong,
    outlineVariant = LightAppColors.border,
    scrim = Color(0xFF000000),
    inverseSurface = LightAppColors.textPrimary,
    inverseOnSurface = LightAppColors.background,
    inversePrimary = DarkAppColors.accent,
    surfaceTint = LightAppColors.accent
)

private val DarkColorScheme = darkColorScheme(
    primary = DarkAppColors.accent,
    onPrimary = DarkAppColors.onAccent,
    primaryContainer = DarkAppColors.accentSoft,
    onPrimaryContainer = DarkAppColors.accent,
    secondary = DarkAppColors.textSecondary,
    onSecondary = DarkAppColors.background,
    secondaryContainer = DarkAppColors.surfaceMuted,
    onSecondaryContainer = DarkAppColors.textPrimary,
    tertiary = DarkAppColors.warning,
    onTertiary = DarkAppColors.background,
    tertiaryContainer = DarkAppColors.warningSoft,
    onTertiaryContainer = DarkAppColors.warning,
    error = DarkAppColors.danger,
    onError = Color(0xFF3B0A08),
    errorContainer = DarkAppColors.dangerSoft,
    onErrorContainer = Color(0xFFFFDAD6),
    background = DarkAppColors.background,
    onBackground = DarkAppColors.textPrimary,
    surface = DarkAppColors.surface,
    onSurface = DarkAppColors.textPrimary,
    surfaceVariant = DarkAppColors.surfaceMuted,
    onSurfaceVariant = DarkAppColors.textSecondary,
    outline = DarkAppColors.borderStrong,
    outlineVariant = DarkAppColors.border,
    scrim = Color(0xFF000000),
    inverseSurface = DarkAppColors.textPrimary,
    inverseOnSurface = DarkAppColors.background,
    inversePrimary = LightAppColors.accent,
    surfaceTint = DarkAppColors.accent
)

private val AppShapes = Shapes(
    extraSmall = RoundedCornerShape(10.dp),
    small = RoundedCornerShape(16.dp),
    medium = RoundedCornerShape(22.dp),
    large = RoundedCornerShape(28.dp),
    extraLarge = RoundedCornerShape(32.dp)
)

private fun ColorScheme.toAppColors(darkTheme: Boolean): AppColors {
    val fallback = if (darkTheme) DarkAppColors else LightAppColors
    return AppColors(
        background = background,
        surface = surface,
        surfaceMuted = surfaceVariant,
        surfaceSunken = surfaceVariant.copy(alpha = 0.72f),
        border = outlineVariant,
        borderStrong = outline,
        textPrimary = onSurface,
        textSecondary = onSurfaceVariant,
        textTertiary = onSurfaceVariant.copy(alpha = 0.65f),
        accent = primary,
        accentSoft = primaryContainer,
        onAccent = onPrimary,
        success = fallback.success,
        successSoft = fallback.successSoft,
        warning = tertiary,
        warningSoft = tertiaryContainer,
        danger = error,
        dangerSoft = errorContainer,
        isDark = darkTheme
    )
}

@Composable
fun MessageForwarderTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    dynamicColor: Boolean = true,
    content: @Composable () -> Unit
) {
    val context = LocalContext.current
    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColorScheme
        else -> LightColorScheme
    }
    val appColors = if (dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        colorScheme.toAppColors(darkTheme)
    } else {
        if (darkTheme) DarkAppColors else LightAppColors
    }

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as? Activity)?.window ?: return@SideEffect
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = !darkTheme
                isAppearanceLightNavigationBars = !darkTheme
            }
        }
    }

    CompositionLocalProvider(LocalAppColors provides appColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography,
            shapes = AppShapes,
            content = content
        )
    }
}

/** Shorthand for the app's extended design tokens. */
val MaterialTheme.appColors: AppColors
    @Composable
    @ReadOnlyComposable
    get() = LocalAppColors.current

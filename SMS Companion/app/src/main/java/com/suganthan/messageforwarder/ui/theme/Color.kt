package com.suganthan.messageforwarder.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * A small, opinionated palette used across the app. Keeping these tokens in one
 * place makes every screen feel like it belongs to the same product.
 */
@Immutable
data class AppColors(
    val background: Color,
    val surface: Color,
    val surfaceMuted: Color,
    val surfaceSunken: Color,
    val border: Color,
    val borderStrong: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textTertiary: Color,
    val accent: Color,
    val accentSoft: Color,
    val onAccent: Color,
    val success: Color,
    val successSoft: Color,
    val warning: Color,
    val warningSoft: Color,
    val danger: Color,
    val dangerSoft: Color,
    val isDark: Boolean
)

val LightAppColors = AppColors(
    background = Color(0xFFF7F7FC),
    surface = Color(0xFFFFFFFF),
    surfaceMuted = Color(0xFFEEEEF8),
    surfaceSunken = Color(0xFFE3E4F2),
    border = Color(0xFFE1E2EF),
    borderStrong = Color(0xFFC5C7DC),
    textPrimary = Color(0xFF141624),
    textSecondary = Color(0xFF54586F),
    textTertiary = Color(0xFF83889E),
    accent = Color(0xFF4338CA),
    accentSoft = Color(0xFFE0E7FF),
    onAccent = Color(0xFFFFFFFF),
    success = Color(0xFF0D9488),
    successSoft = Color(0xFFCCFBF1),
    warning = Color(0xFFD97706),
    warningSoft = Color(0xFFFEF3C7),
    danger = Color(0xFFDC2626),
    dangerSoft = Color(0xFFFEE2E2),
    isDark = false
)

val DarkAppColors = AppColors(
    background = Color(0xFF0E101A),
    surface = Color(0xFF171A28),
    surfaceMuted = Color(0xFF1F2335),
    surfaceSunken = Color(0xFF292E44),
    border = Color(0xFF2C3147),
    borderStrong = Color(0xFF3E4460),
    textPrimary = Color(0xFFF1F3FA),
    textSecondary = Color(0xFFA5AAC4),
    textTertiary = Color(0xFF727792),
    accent = Color(0xFFA5B4FC),
    accentSoft = Color(0xFF2A285C),
    onAccent = Color(0xFF13113A),
    success = Color(0xFF5EEAD4),
    successSoft = Color(0xFF123835),
    warning = Color(0xFFFBBF24),
    warningSoft = Color(0xFF3A2A10),
    danger = Color(0xFFFCA5A5),
    dangerSoft = Color(0xFF45191B),
    isDark = true
)

val LocalAppColors = staticCompositionLocalOf { LightAppColors }

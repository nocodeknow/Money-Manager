package com.suganthan.messageforwarder.util

import java.util.regex.Pattern

data class OtpCheckResult(
    val isOtp: Boolean,
    val reason: String? = null
)

object OtpDetector {

    // Primary keywords indicating an authentication / OTP message
    private val OTP_PRIMARY_KEYWORDS = listOf(
        "otp",
        "one-time password",
        "one time password",
        "verification code",
        "verify code",
        "verification pin",
        "security code",
        "login code",
        "auth code",
        "passcode",
        "secret code",
        "confirmation code",
        "2-step verification",
        "two-factor",
        "2fa"
    )

    // Security warning or context phrases common in OTPs
    private val OTP_WARNING_PHRASES = listOf(
        "do not share",
        "never share",
        "don't share",
        "valid for",
        "expires in",
        "use this code",
        "enter this code",
        "is your verification code",
        "is your security code",
        "is your login code",
        "is your code",
        "to verify your",
        "to verify phone",
        "to verify account",
        "to log into",
        "for your login",
        "do not disclose",
        "never disclose"
    )

    // Patterns for codes: 4 to 8 digits, or hyphenated/spaced like 123-456, 123 456, G-123456
    private val CODE_DIGITS_PATTERN = Pattern.compile("\\b(?:[A-Z]-)?[0-9]{3,4}[- ]?[0-9]{3,4}\\b|\\b[0-9]{4,8}\\b")

    // Specific combined patterns
    private val EXPLICIT_OTP_PATTERNS = listOf(
        Pattern.compile("(?i)\\b(?:otp|code|pin)\\s*(?:is|:)\\s*([A-Z0-9-]{4,10})"),
        Pattern.compile("(?i)\\b([A-Z0-9-]{4,10})\\s+is your\\b"),
        Pattern.compile("(?i)use\\s+([A-Z0-9-]{4,10})\\s+to\\s+(verify|login|authenticate)"),
        Pattern.compile("(?i)\\bcode\\s+to\\s+verify\\b"),
        Pattern.compile("(?i)\\b(banking|transaction|debit|credit)\\s+otp\\b"),
        Pattern.compile("(?i)\\b(?:whatsapp|telegram|google|uber|amazon|apple|microsoft|bank)\\s+code\\b"),
        Pattern.compile("(?i)\\bverification\\s+code\\b")
    )

    fun evaluate(
        text: String?,
        hasNotificationCopyAction: Boolean = false,
        customKeywords: List<String> = emptyList()
    ): OtpCheckResult {
        if (text.isNullOrBlank()) {
            return OtpCheckResult(false, null)
        }

        val lowerText = text.lowercase()

        // 1. Google Messages "Copy OTP" notification action detected
        if (hasNotificationCopyAction) {
            return OtpCheckResult(true, "Google Messages identified message as an OTP/Actionable code")
        }

        // 2. Custom keywords configured by user
        for (custom in customKeywords) {
            if (custom.isNotBlank() && lowerText.contains(custom.trim().lowercase())) {
                return OtpCheckResult(true, "Matched custom filter keyword: '$custom'")
            }
        }

        // 3. Explicit regex pattern matches
        for (pattern in EXPLICIT_OTP_PATTERNS) {
            val matcher = pattern.matcher(text)
            if (matcher.find()) {
                return OtpCheckResult(true, "Matched OTP pattern: '${matcher.group(0)}'")
            }
        }

        // 4. Combined check: Has a digit code AND (an OTP keyword OR a warning phrase)
        val hasDigits = CODE_DIGITS_PATTERN.matcher(text).find()

        for (keyword in OTP_PRIMARY_KEYWORDS) {
            if (containsWord(lowerText, keyword)) {
                return if (hasDigits) {
                    OtpCheckResult(true, "Contains OTP keyword '$keyword' with verification digits")
                } else {
                    OtpCheckResult(true, "Contains authentication keyword '$keyword'")
                }
            }
        }

        for (phrase in OTP_WARNING_PHRASES) {
            if (lowerText.contains(phrase)) {
                return OtpCheckResult(true, "Contains security verification phrase '$phrase'")
            }
        }

        return OtpCheckResult(false, null)
    }

    private fun containsWord(source: String, word: String): Boolean {
        val pattern = Pattern.compile("\\b" + Pattern.quote(word) + "\\b", Pattern.CASE_INSENSITIVE)
        return pattern.matcher(source).find()
    }
}

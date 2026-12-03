package com.suganthan.messageforwarder.util

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OtpDetectorTest {

    @Test
    fun testNormalChatMessages_NotFlaggedAsOtp() {
        val nonOtpMessages = listOf(
            "Hey Suganthan, are we still meeting today at 4 PM?",
            "Your order has been delivered by courier. Track here: http://example.com",
            "The doctor will see you tomorrow at 10:30 AM. Reply CANCEL to reschedule.",
            "Can you call me back when you get a chance?",
            "Thanks for your payment of $45. Your invoice is attached.",
            "Reminder: Tomorrow is recycling day in your neighborhood.",
            "Good morning! Hope you have a wonderful day ahead."
        )

        for (msg in nonOtpMessages) {
            val result = OtpDetector.evaluate(msg)
            assertFalse("Expected non-OTP for: '$msg', but was flagged as OTP: ${result.reason}", result.isOtp)
        }
    }

    @Test
    fun testBankOtpMessages_FlaggedAsOtp() {
        val bankOtps = listOf(
            "Your OTP for transaction of INR 3,500 on HDFC Bank Card is 849201. Valid for 10 mins. Do not share with anyone.",
            "Use 591823 as your one-time password to complete your online purchase. Never share this code.",
            "State Bank of India: 492018 is your OTP for UPI registration. Valid for 5 minutes.",
            "Axis Bank: OTP for login is 382910. Do not disclose to anyone including bank staff."
        )

        for (msg in bankOtps) {
            val result = OtpDetector.evaluate(msg)
            assertTrue("Expected OTP for: '$msg'", result.isOtp)
        }
    }

    @Test
    fun testTechAppVerificationCodes_FlaggedAsOtp() {
        val techCodes = listOf(
            "G-392810 is your Google verification code.",
            "Your WhatsApp code is 849-201. You can also tap on this link to verify your phone: ...",
            "Your Uber code is 4921. Never share this code with anyone.",
            "849203 is your Amazon security code. It expires in 15 minutes.",
            "Telegram code: 49102. You can also tap on this link to log in: ..."
        )

        for (msg in techCodes) {
            val result = OtpDetector.evaluate(msg)
            assertTrue("Expected OTP for: '$msg'", result.isOtp)
        }
    }

    @Test
    fun testGoogleMessagesNotificationAction_FlaggedAsOtp() {
        // Even if message body was ambiguous, if Google Messages tagged it with a Copy Code action:
        val result = OtpDetector.evaluate("392811", hasNotificationCopyAction = true)
        assertTrue(result.isOtp)
    }

    @Test
    fun testCustomKeywords_FlaggedAsOtp() {
        val customKeywords = listOf("secretpin", "tempkey")
        val result = OtpDetector.evaluate("Your secretpin for entry is ready", customKeywords = customKeywords)
        assertTrue(result.isOtp)
    }
}

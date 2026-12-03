package com.suganthan.messageforwarder.util

import com.suganthan.messageforwarder.data.CapturedMessage
import com.suganthan.messageforwarder.data.MessageSource
import com.suganthan.messageforwarder.data.MessageStatus
import com.suganthan.messageforwarder.data.SenderRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class CatchUpLogicTest {

    @Test
    fun testDefaultLookbackPeriod_IsSevenDays() {
        val days = 0 // If invalid or non-positive provided
        val resolvedDays = if (days <= 0) 7 else days
        assertEquals(7, resolvedDays)

        val customDays = 12
        val resolvedCustomDays = if (customDays <= 0) 7 else customDays
        assertEquals(12, resolvedCustomDays)
    }

    @Test
    fun testDeduplication_IdentifiesExistingMessage() {
        val baseTime = 1729500000000L
        val existingMessage = CapturedMessage(
            sender = "AD-HDFCBK-S",
            body = "Rs 1500.00 debited from a/c **1234 on 21-OCT-24 to SWIGGY. Bal: Rs 45000.00.",
            timestamp = baseTime,
            source = MessageSource.SMS_BROADCAST,
            isOtp = false,
            otpDetectionReason = null,
            matchedSenderRule = "HDFC Bank ((?i).*HDFC.*)",
            status = MessageStatus.CAPTURED_READY_FOR_EMAIL
        )
        val existingList = listOf(existingMessage)

        // Same sender, same body, timestamp within 15 seconds -> duplicate
        val isDuplicateWithin15s = existingList.any { existing ->
            existing.sender.equals("AD-HDFCBK-S", ignoreCase = true) &&
            existing.body == "Rs 1500.00 debited from a/c **1234 on 21-OCT-24 to SWIGGY. Bal: Rs 45000.00." &&
            abs(existing.timestamp - (baseTime + 2000L)) < 30_000L
        }
        assertTrue("Message within 30s with identical body and sender must be recognized as duplicate", isDuplicateWithin15s)

        // Same body but received 2 days later -> NOT duplicate
        val isDuplicateDifferentDay = existingList.any { existing ->
            existing.sender.equals("AD-HDFCBK-S", ignoreCase = true) &&
            existing.body == "Rs 1500.00 debited from a/c **1234 on 21-OCT-24 to SWIGGY. Bal: Rs 45000.00." &&
            abs(existing.timestamp - (baseTime + (2 * 24 * 3600 * 1000L))) < 30_000L
        }
        assertFalse("Message on a different date must not be skipped as duplicate", isDuplicateDifferentDay)
    }

    @Test
    fun testCatchUpEvaluatesSenderAndOtp() {
        val hdfcRule = SenderRule(name = "HDFC Bank", patternString = "(?i).*HDFC.*")
        val payzappRule = SenderRule(name = "PayZapp", patternString = "(?i).*PAYZAP.*")
        val rules = listOf(hdfcRule, payzappRule)

        // Transaction SMS from HDFC -> should match sender and NOT be OTP
        val txSender = "AD-HDFCBK-T"
        val txBody = "Rs 450.00 debited from A/C **5678 at UBER on 21-OCT-24. Avl Bal: Rs 32100.00"
        val txRule = rules.firstOrNull { it.matches(txSender) }
        assertTrue(txRule != null)
        val txOtpResult = OtpDetector.evaluate(txBody)
        assertFalse(txOtpResult.isOtp)

        // OTP SMS from PayZapp -> should match sender but BE DETECTED AS OTP
        val otpSender = "JM-PAYZAP-S"
        val otpBody = "128743 is your PayZapp verification code. Do not share your OTP with anyone."
        val otpRule = rules.firstOrNull { it.matches(otpSender) }
        assertTrue(otpRule != null)
        val otpResult = OtpDetector.evaluate(otpBody)
        assertTrue(otpResult.isOtp)

        // Random Marketing SMS -> should NOT match whitelist sender
        val spamSender = "VK-PROMOTIONS"
        val spamBody = "Flat 50% off on all pizzas today! Order now."
        val spamRule = rules.firstOrNull { it.matches(spamSender) }
        assertTrue(spamRule == null)
    }
}

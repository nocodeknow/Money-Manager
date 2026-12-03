package com.suganthan.messageforwarder.util

import com.suganthan.messageforwarder.data.SenderRule
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SenderFilterTest {

    @Test
    fun testUserSpecificSenders_FromScreenshots() {
        val hdfcRule = SenderRule(name = "HDFC Bank", patternString = "(?i).*HDFC.*")
        val payzappRule = SenderRule(name = "PayZapp", patternString = "(?i).*PAYZAP.*")

        val userHdfcSenders = listOf(
            "JX-HDFCBK-S",
            "AD-HDFCBK-S",
            "BP-HDFCBN-S",
            "JM-HDFCBN-S",
            "JM-HDFCBK-S",
            "AX-HDFCBN-P",
            "BP-HDFCBK-S",
            "JD-HDFCBN-S",
            "VM-HDFCBK-S",
            "VM-HDFCBK-T",
            "AD-HDFCBK-T",
            "JD-HDFCBK-S"
        )

        for (sender in userHdfcSenders) {
            assertTrue("HDFC rule should match '$sender'", hdfcRule.matches(sender))
        }

        val userPayzappSenders = listOf(
            "JM-PAYZAP-S",
            "JD-PAYZAP-S",
            "BP-PAYZAP-S"
        )

        for (sender in userPayzappSenders) {
            assertTrue("PayZapp rule should match '$sender'", payzappRule.matches(sender))
        }
    }

    @Test
    fun testUnmatchedSenders_RejectedByRegex() {
        val hdfcRule = SenderRule(name = "HDFC Bank", patternString = "(?i).*HDFC.*")
        val payzappRule = SenderRule(name = "PayZapp", patternString = "(?i).*PAYZAP.*")

        val nonMatchingSenders = listOf(
            "AD-PROMOTION",
            "PIZZA-HUT",
            "RANDOM-CASINO",
            "FRIEND-MOBILE",
            "+919876543210"
        )

        for (sender in nonMatchingSenders) {
            assertFalse("HDFC rule should NOT match '$sender'", hdfcRule.matches(sender))
            assertFalse("PayZapp rule should NOT match '$sender'", payzappRule.matches(sender))
        }
    }
}

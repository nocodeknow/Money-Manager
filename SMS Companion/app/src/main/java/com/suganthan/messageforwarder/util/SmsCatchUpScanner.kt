package com.suganthan.messageforwarder.util

import android.content.Context
import android.provider.Telephony
import android.util.Log
import com.suganthan.messageforwarder.data.CapturedMessage
import com.suganthan.messageforwarder.data.MessageRepository
import com.suganthan.messageforwarder.data.MessageSource
import com.suganthan.messageforwarder.data.MessageStatus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class CatchUpResult(
    val totalScanned: Int,
    val matchedSendersCount: Int,
    val duplicatesSkippedCount: Int,
    val newCapturedCount: Int,
    val newBlockedOtpsCount: Int,
    val lookbackDays: Int,
    val newlyCapturedMessages: List<CapturedMessage>
)

object SmsCatchUpScanner {

    private const val TAG = "SmsCatchUpScanner"

    suspend fun performCatchUp(
        context: Context,
        days: Int = 7,
        repository: MessageRepository
    ): CatchUpResult = withContext(Dispatchers.IO) {
        val lookbackDays = days.coerceIn(1, 7)
        val cutoffTimestamp = System.currentTimeMillis() - (lookbackDays.toLong() * 24L * 60L * 60L * 1000L)
        val existingByKey = repository.recentTimestampsByKey(cutoffTimestamp - 86_400_000L)

        var totalScanned = 0
        var matchedSendersCount = 0
        var duplicatesSkippedCount = 0
        var newCapturedCount = 0
        var newBlockedOtpsCount = 0

        val newCapturedList = mutableListOf<CapturedMessage>()
        val activeRules = (repository.senderRules.value ?: emptyList()).filter { it.isEnabled }
        val isFilterEnabled = repository.isSenderFilterEnabled.value ?: true
        val customKeywords = repository.getCustomKeywords()

        // Fast lookup for deduplication within current batch
        val batchSignatures = mutableSetOf<String>()

        val projection = arrayOf(
            Telephony.Sms.Inbox._ID,
            Telephony.Sms.Inbox.ADDRESS,
            Telephony.Sms.Inbox.BODY,
            Telephony.Sms.Inbox.DATE
        )

        val selection = "${Telephony.Sms.Inbox.DATE} >= ?"
        val selectionArgs = arrayOf(cutoffTimestamp.toString())
        val sortOrder = "${Telephony.Sms.Inbox.DATE} DESC"

        try {
            val cursor = context.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                projection,
                selection,
                selectionArgs,
                sortOrder
            )

            cursor?.use { c ->
                val addressCol = c.getColumnIndex(Telephony.Sms.Inbox.ADDRESS)
                val bodyCol = c.getColumnIndex(Telephony.Sms.Inbox.BODY)
                val dateCol = c.getColumnIndex(Telephony.Sms.Inbox.DATE)

                while (c.moveToNext()) {
                    totalScanned++
                    val sender = if (addressCol != -1) c.getString(addressCol) ?: "" else ""
                    val body = if (bodyCol != -1) c.getString(bodyCol) ?: "" else ""
                    val timestamp = if (dateCol != -1) c.getLong(dateCol) else System.currentTimeMillis()

                    val trimmedSender = sender.trim()
                    val trimmedBody = body.trim()
                    if (trimmedBody.isEmpty()) continue

                    // 1. Sender Whitelist Gate (HDFC / PayZapp regex)
                    var matchedRuleName: String? = null
                    if (isFilterEnabled && activeRules.isNotEmpty()) {
                        val matched = activeRules.firstOrNull { it.matches(trimmedSender) }
                        if (matched == null) {
                            // Non-matching sender: skip
                            continue
                        }
                        matchedRuleName = "${matched.name} (${matched.patternString})"
                    }
                    matchedSendersCount++

                    // 2. Strict Deduplication Check:
                    // Check against already persisted messages in repository (single-query in-memory lookup)
                    val repoKey = "${trimmedSender.lowercase()}\u0000$trimmedBody"
                    val isAlreadyInRepo = existingByKey[repoKey]?.any { kotlin.math.abs(it - timestamp) < 86_400_000L } == true

                    // Intra-batch signature (sender + date rounded to minute + body hash)
                    val batchKey = "$trimmedSender:${timestamp / 60000L}:${trimmedBody.hashCode()}"
                    val isAlreadyInBatch = batchSignatures.contains(batchKey)

                    if (isAlreadyInRepo || isAlreadyInBatch) {
                        duplicatesSkippedCount++
                        continue
                    }

                    batchSignatures.add(batchKey)

                    // 3. OTP Detection Gate
                    val otpResult = OtpDetector.evaluate(
                        text = trimmedBody,
                        hasNotificationCopyAction = false,
                        customKeywords = customKeywords
                    )

                    val capturedMessage = CapturedMessage(
                        sender = trimmedSender.ifEmpty { "Unknown" },
                        body = trimmedBody,
                        timestamp = timestamp,
                        source = MessageSource.SMS_BROADCAST,
                        isOtp = otpResult.isOtp,
                        otpDetectionReason = otpResult.reason,
                        matchedSenderRule = matchedRuleName,
                        status = if (otpResult.isOtp) MessageStatus.FILTERED_OTP else MessageStatus.CAPTURED_READY_FOR_EMAIL
                    )

                    newCapturedList.add(capturedMessage)

                    if (otpResult.isOtp) {
                        newBlockedOtpsCount++
                    } else {
                        newCapturedCount++
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error querying SMS inbox provider during catch-up", e)
        }

        // Atomically process and persist newly captured messages
        if (newCapturedList.isNotEmpty()) {
            repository.processDirectCapturedMessages(newCapturedList)
        }

        // Record the catch-up timestamp in prefs
        repository.recordCatchUpTimestamp()

        CatchUpResult(
            totalScanned = totalScanned,
            matchedSendersCount = matchedSendersCount,
            duplicatesSkippedCount = duplicatesSkippedCount,
            newCapturedCount = newCapturedCount,
            newBlockedOtpsCount = newBlockedOtpsCount,
            lookbackDays = lookbackDays,
            newlyCapturedMessages = newCapturedList
        )
    }
}

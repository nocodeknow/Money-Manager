package com.suganthan.messageforwarder.data

import androidx.compose.runtime.Immutable
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

enum class MessageSource {
    SMS_BROADCAST,
    SIMULATED_TEST
}

enum class MessageStatus {
    CAPTURED_READY_FOR_EMAIL,
    FORWARDED_EMAIL_SUCCESS,
    FORWARD_EMAIL_FAILED,
    FILTERED_OTP,
    FILTERED_SENDER_MISMATCH
}

@Immutable
data class CapturedMessage(
    val id: String = java.util.UUID.randomUUID().toString(),
    val sender: String,
    val body: String,
    val timestamp: Long = System.currentTimeMillis(),
    val source: MessageSource = MessageSource.SMS_BROADCAST,
    val isOtp: Boolean = false,
    val otpDetectionReason: String? = null,
    val matchedSenderRule: String? = null,
    val status: MessageStatus = if (isOtp) MessageStatus.FILTERED_OTP else MessageStatus.CAPTURED_READY_FOR_EMAIL,
    val forwardedEmailId: Long? = null,
    val forwardedTimestamp: Long? = null,
    val forwardError: String? = null
) {
    fun formattedTime(): String {
        val sdf = SimpleDateFormat("HH:mm:ss, MMM dd", Locale.getDefault())
        return sdf.format(Date(timestamp))
    }

    fun formattedForwardedTime(): String {
        val time = forwardedTimestamp ?: return ""
        val sdf = SimpleDateFormat("HH:mm:ss", Locale.getDefault())
        return sdf.format(Date(time))
    }
}

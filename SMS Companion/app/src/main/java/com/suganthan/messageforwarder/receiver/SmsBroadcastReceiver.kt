package com.suganthan.messageforwarder.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import com.suganthan.messageforwarder.data.MessageRepository
import com.suganthan.messageforwarder.data.MessageSource

class SmsBroadcastReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val pending = goAsync()
        try {
            val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
            if (messages.isNullOrEmpty()) { pending.finish(); return }

            val sender = messages[0].displayOriginatingAddress ?: "Unknown"
            val timestamp = messages[0].timestampMillis
            val fullBody = StringBuilder()

            for (sms in messages) {
                fullBody.append(sms.displayMessageBody)
            }

            val body = fullBody.toString()
            Log.d("SmsBroadcastReceiver", "Processing incoming SMS")

            val repo = MessageRepository.getInstance(context)
            val captured = repo.processIncomingMessage(
                sender = sender,
                body = body,
                source = MessageSource.SMS_BROADCAST,
                timestamp = timestamp,
                onStored = { pending.finish() }
            )
            if (captured == null) pending.finish()
        } catch (e: Exception) {
            Log.e("SmsBroadcastReceiver", "Error receiving SMS", e)
            pending.finish()
        }
    }
}

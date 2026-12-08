package com.suganthan.messageforwarder.util

import android.util.Log
import com.suganthan.messageforwarder.data.CapturedMessage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class ForwardResult(
    val success: Boolean,
    val emailId: Long? = null,
    val target: String? = null,
    val errorMessage: String? = null
)

object EmailForwarder {

    suspend fun forwardToAgent(
        message: CapturedMessage,
        endpointUrl: String,
        apiKey: String
    ): ForwardResult = withContext(Dispatchers.IO) {
        var connection: HttpURLConnection? = null
        try {
            val trimmedKey = apiKey.trim()
            if (trimmedKey.isEmpty()) {
                return@withContext ForwardResult(
                    success = false,
                    errorMessage = "Forwarding API key is not configured."
                )
            }
            val url = URL(endpointUrl.trim())
            if (!url.protocol.equals("https", ignoreCase = true)) {
                return@withContext ForwardResult(
                    success = false,
                    errorMessage = "Forwarding endpoint must use HTTPS."
                )
            }
            connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                doInput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("X-Forwarder-Key", trimmedKey)
            }

            val jsonPayload = JSONObject().apply {
                put("sender", message.sender)
                put("body", message.body)
                put("timestamp", message.timestamp)
                put("externalId", message.id)
            }

            OutputStreamWriter(connection.outputStream, "UTF-8").use { writer ->
                writer.write(jsonPayload.toString())
                writer.flush()
            }

            val statusCode = connection.responseCode
            val responseStream = if (statusCode in 200..299) connection.inputStream else connection.errorStream
            val responseText = responseStream?.bufferedReader()?.use { it.readText() } ?: ""

            if (statusCode in 200..299) {
                val respJson = if (responseText.trimStart().startsWith("{")) JSONObject(responseText) else null
                val emailId = respJson?.optLong("emailId", -1L)?.takeIf { it > 0 }
                val target = respJson?.optString("target")?.takeIf { it.isNotBlank() }
                Log.i("EmailForwarder", "Forwarded SMS [${message.sender}] -> HTTP $statusCode")
                ForwardResult(success = true, emailId = emailId, target = target)
            } else {
                Log.e("EmailForwarder", "Failed to forward SMS [${message.sender}], HTTP $statusCode: $responseText")
                ForwardResult(success = false, errorMessage = "HTTP $statusCode: $responseText")
            }
        } catch (e: Exception) {
            Log.e("EmailForwarder", "Network error forwarding SMS [${message.sender}]", e)
            ForwardResult(success = false, errorMessage = e.message ?: "Network error")
        } finally {
            connection?.disconnect()
        }
    }
}

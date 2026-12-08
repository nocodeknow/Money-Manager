package com.suganthan.messageforwarder.data

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.suganthan.messageforwarder.util.EmailForwarder
import com.suganthan.messageforwarder.util.ForwardResult
import com.suganthan.messageforwarder.util.OtpDetector
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancel
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.Executors
import java.util.concurrent.ConcurrentHashMap

class MessageRepository internal constructor(
    context: Context,
    preferencesName: String = "sms_forwarder_prefs",
    databaseName: String = "message_history.db",
    private val retentionMs: Long = SEVEN_DAYS_MS
) : java.io.Closeable {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
    private val gson = Gson()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val repoScope = CoroutineScope(Dispatchers.IO)

    private val storageDispatcher = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private val storageScope = CoroutineScope(
        SupervisorJob() + storageDispatcher +
            CoroutineExceptionHandler { _, error -> Log.e("MessageRepository", "History operation failed", error) }
    )
    private val storeDelegate = lazy {
        MessageStore(context.applicationContext, databaseName).also { it.migrateLegacy(prefs) }
    }
    private val store by storeDelegate

    override fun close() {
        repoScope.cancel()
        storageScope.cancel()
        storageDispatcher.close()
        if (storeDelegate.isInitialized()) store.close()
    }
    private data class HistoryRequest(val otp: Boolean, val status: MessageStatus?, val limit: Int = 30, val token: Long = System.nanoTime())
    @Volatile private var historyRequest: HistoryRequest? = null
    private val historyPageCache = ConcurrentHashMap<Triple<Boolean, MessageStatus?, Int>, Pair<List<CapturedMessage>, Int>>()
    private val _history = MutableStateFlow(MessageHistoryState())
    val history = _history.asStateFlow()

    /** Opening a history destination is an explicit request; Home never reads message bodies. */
    @Synchronized
    fun requestHistory(otp: Boolean, status: MessageStatus? = null): Long {
        val request = HistoryRequest(otp, status)
        historyRequest = request
        val cached = historyPageCache[Triple(otp, status, request.limit)]
        if (cached != null) {
            _history.value = MessageHistoryState(cached.first, cached.second)
            return request.token
        }
        _history.value = MessageHistoryState(isLoading = true)
        storageScope.launch { refreshHistory() }
        return request.token
    }

    @Synchronized
    fun loadMoreHistory() {
        val request = historyRequest ?: return
        if (_history.value.isLoading || !_history.value.hasMore) return
        historyRequest = request.copy(limit = (request.limit + 30).coerceAtMost(1000))
        _history.value = _history.value.copy(isLoading = true)
        storageScope.launch { refreshHistory() }
    }

    @Synchronized
    fun retryHistory() {
        if (historyRequest == null || _history.value.isLoading) return
        _history.value = _history.value.copy(isLoading = true, error = null)
        storageScope.launch { refreshHistory() }
    }

    @Synchronized
    fun releaseHistory(token: Long) {
        if (historyRequest?.token != token) return
        historyRequest = null
        _history.value = MessageHistoryState()
    }

    private fun refreshHistory() {
        val request = historyRequest ?: return
        try {
            val cacheKey = Triple(request.otp, request.status, request.limit)
            val cached = historyPageCache[cacheKey]
            val (messages, total) = cached ?: run {
                val m = store.page(request.otp, request.status, request.limit)
                val t = store.count(request.otp, request.status)
                (m to t).also { historyPageCache[cacheKey] = it }
            }
            synchronized(this) {
                if (historyRequest === request) _history.value = MessageHistoryState(messages, total)
            }
        } catch (e: Exception) {
            Log.e("MessageRepository", "Could not load history", e)
            synchronized(this) {
                if (historyRequest === request) _history.value = _history.value.copy(
                    isLoading = false, error = "Could not load messages. Please try again.")
            }
        }
    }

    private fun pruneExpiredLocked() {
        if (retentionMs <= 0L) return
        val cutoff = System.currentTimeMillis() - retentionMs
        val deleted = store.pruneOlderThan(cutoff)
        if (deleted > 0) {
            historyPageCache.clear()
            Log.d("MessageRepository", "Pruned $deleted messages older than 7 days")
        }
    }

    private fun refreshCounts() {
        val counts = store.counts()
        mainHandler.post {
            _capturedCount.value = counts.captured
            _filteredCount.value = counts.filtered
            _forwardedCount.value = counts.forwarded
            _failedForwardCount.value = counts.failed
        }
        refreshHistory()
    }

    fun containsMessage(sender: String, body: String, timestamp: Long): Boolean =
        store.contains(sender, body, timestamp)

    fun recentTimestampsByKey(sinceTimestamp: Long): Map<String, List<Long>> =
        store.recentTimestampsByKey(sinceTimestamp)

    private val _capturedCount = MutableLiveData(0)
    val capturedCount: LiveData<Int> = _capturedCount

    private val _filteredCount = MutableLiveData(0)
    val filteredCount: LiveData<Int> = _filteredCount

    private val _forwardedCount = MutableLiveData(0)
    val forwardedCount: LiveData<Int> = _forwardedCount

    private val _failedForwardCount = MutableLiveData(0)
    val failedForwardCount: LiveData<Int> = _failedForwardCount

    private val _skippedSenderCount = MutableLiveData(0)
    val skippedSenderCount: LiveData<Int> = _skippedSenderCount

    // Sender Rules
    private val _senderRules = MutableLiveData<List<SenderRule>>(emptyList())
    val senderRules: LiveData<List<SenderRule>> = _senderRules

    private val _isSenderFilterEnabled = MutableLiveData(true)
    val isSenderFilterEnabled: LiveData<Boolean> = _isSenderFilterEnabled

    // Email Forwarding Settings
    private val _isEmailForwardingEnabled = MutableLiveData(true)
    val isEmailForwardingEnabled: LiveData<Boolean> = _isEmailForwardingEnabled

    // Cache of recent messages for live broadcast deduplication
    private val recentMessageCache = ConcurrentHashMap<String, Long>()
    private val DEDUPLICATION_WINDOW_MS = 5000L

    // In-flight tracking to prevent duplicate network dispatches when buttons are pressed repeatedly
    private val inFlightMessageIds = ConcurrentHashMap.newKeySet<String>()

    init {
        storageScope.launch {
            try {
                pruneExpiredLocked()
                refreshCounts()
            } catch (e: Exception) {
                Log.e("MessageRepository", "Could not open history", e)
            }
        }
        loadSenderRules()
        loadEmailSettings()
    }

    @Synchronized
    fun processIncomingMessage(
        sender: String,
        body: String,
        source: MessageSource = MessageSource.SMS_BROADCAST,
        timestamp: Long = System.currentTimeMillis(),
        onStored: () -> Unit = {}
    ): CapturedMessage? {
        val trimmedSender = sender.trim()
        val trimmedBody = body.trim()

        if (trimmedBody.isEmpty()) return null

        // Deduplication check
        val dedupeKey = "$trimmedSender:${trimmedBody.hashCode()}"
        val now = System.currentTimeMillis()
        val lastSeen = recentMessageCache[dedupeKey]
        if (lastSeen != null && (now - lastSeen) < DEDUPLICATION_WINDOW_MS) {
            Log.d("MessageRepository", "Duplicate SMS ignored: $dedupeKey")
            return null
        }
        recentMessageCache[dedupeKey] = now
        cleanRecentCache(now)

        // 1. Sender Regex Whitelist Gate
        val filterEnabled = _isSenderFilterEnabled.value ?: true
        val activeRules = (_senderRules.value ?: emptyList()).filter { it.isEnabled }
        var matchedRuleName: String? = null

        if (filterEnabled && activeRules.isNotEmpty()) {
            val matched = activeRules.firstOrNull { it.matches(trimmedSender) }
            if (matched == null) {
                Log.d("MessageRepository", "Sender '$trimmedSender' does not match any active regex. Skipping.")
                mainHandler.post {
                    _skippedSenderCount.value = (_skippedSenderCount.value ?: 0) + 1
                }
                return null
            }
            matchedRuleName = "${matched.name} (${matched.patternString})"
        }

        // 2. OTP Evaluation Gate
        val customKeywords = getCustomKeywords()
        val otpResult = OtpDetector.evaluate(
            text = trimmedBody,
            hasNotificationCopyAction = false,
            customKeywords = customKeywords
        )

        val message = CapturedMessage(
            sender = trimmedSender.ifEmpty { "Unknown" },
            body = trimmedBody,
            timestamp = timestamp,
            source = source,
            isOtp = otpResult.isOtp,
            otpDetectionReason = otpResult.reason,
            matchedSenderRule = matchedRuleName,
            status = if (otpResult.isOtp) MessageStatus.FILTERED_OTP else MessageStatus.CAPTURED_READY_FOR_EMAIL
        )

        processDirectCapturedMessages(listOf(message), onStored)

        return message
    }

    @Synchronized
    fun processDirectCapturedMessage(message: CapturedMessage) {
        processDirectCapturedMessages(listOf(message))
    }

    @Synchronized
    fun processDirectCapturedMessages(messages: List<CapturedMessage>, onStored: () -> Unit = {}) {
        if (messages.isEmpty()) { onStored(); return }
        storageScope.launch {
            try {
                store.insert(messages)
                historyPageCache.clear()
                pruneExpiredLocked()
                refreshCounts()
                if (_isEmailForwardingEnabled.value == true) {
                    messages.filter { !it.isOtp && it.status != MessageStatus.FORWARDED_EMAIL_SUCCESS }
                        .forEach { forwardMessage(it) }
                }
            } catch (e: Exception) {
                Log.e("MessageRepository", "Could not save incoming messages", e)
            } finally {
                onStored()
            }
        }
    }

    // Email Forwarding execution with in-flight concurrency guard
    fun forwardMessage(message: CapturedMessage) {
        if (message.isOtp) return
        if (message.status == MessageStatus.FORWARDED_EMAIL_SUCCESS) return

        // In-flight guard: If already being forwarded in a background coroutine, don't trigger duplicate HTTP POST
        if (!inFlightMessageIds.add(message.id)) {
            Log.d("MessageRepository", "Forwarding already in flight for message ${message.id}. Skipping duplicate trigger.")
            return
        }

        val endpoint = getForwardingEndpoint()
        val apiKey = getForwardingApiKey()

        repoScope.launch {
            try {
                val result = EmailForwarder.forwardToAgent(
                    message = message,
                    endpointUrl = endpoint,
                    apiKey = apiKey
                )

                storageScope.launch persistResult@{
                    try {
                        val stored = store.find(message.id) ?: return@persistResult
                        store.update(if (result.success) stored.copy(
                            status = MessageStatus.FORWARDED_EMAIL_SUCCESS,
                            forwardedEmailId = result.emailId,
                            forwardedTimestamp = System.currentTimeMillis(), forwardError = null
                        ) else stored.copy(status = MessageStatus.FORWARD_EMAIL_FAILED, forwardError = result.errorMessage))
                        historyPageCache.clear()
                        refreshCounts()
                    } finally {
                        inFlightMessageIds.remove(message.id)
                    }
                }
            } catch (e: Exception) {
                inFlightMessageIds.remove(message.id)
                Log.e("MessageRepository", "Delivery failed", e)
            }
        }
    }

    // Bulk retry all failed or unforwarded messages with in-flight filtering
    fun forwardAllPendingAndFailed() {
        storageScope.launch { store.pending().forEach { forwardMessage(it) } }
    }

    suspend fun sendTestForward(): ForwardResult {
        val testMessage = CapturedMessage(
            sender = "AD-HDFCBK-S",
            body = "Rs 100.00 debited from A/C **1234 on ${java.text.SimpleDateFormat("dd-MMM-yy HH:mm", java.util.Locale.getDefault()).format(java.util.Date())} to TEST-FORWARD. Avl Bal: Rs 50,000.00.",
            source = MessageSource.SIMULATED_TEST,
            matchedSenderRule = "HDFC Bank ((?i).*HDFC.*)"
        )
        return EmailForwarder.forwardToAgent(
            message = testMessage,
            endpointUrl = getForwardingEndpoint(),
            apiKey = getForwardingApiKey()
        )
    }

    // Email Forwarding Settings
    fun setEmailForwardingEnabled(enabled: Boolean) {
        prefs.edit().putBoolean("email_forwarding_enabled", enabled).apply()
        mainHandler.post {
            _isEmailForwardingEnabled.value = enabled
        }
    }

    fun getForwardingEndpoint(): String {
        val stored = prefs.getString("forwarding_endpoint", null)?.trim()
        if (stored.isNullOrEmpty() || stored == LEGACY_ENDPOINT) {
            if (stored == LEGACY_ENDPOINT) {
                prefs.edit().putString("forwarding_endpoint", DEFAULT_ENDPOINT).apply()
            }
            return DEFAULT_ENDPOINT
        }
        return stored
    }

    fun setForwardingEndpoint(endpoint: String) {
        prefs.edit().putString("forwarding_endpoint", endpoint.trim()).apply()
    }

    fun getForwardingApiKey(): String {
        return prefs.getString("forwarding_api_key", DEFAULT_API_KEY) ?: DEFAULT_API_KEY
    }

    fun setForwardingApiKey(key: String) {
        prefs.edit().putString("forwarding_api_key", key.trim()).apply()
    }

    fun getTargetEmail(): String {
        return prefs.getString("target_email", "money-manager.meegonemad.qzz.io") ?: "money-manager.meegonemad.qzz.io"
    }

    private fun loadEmailSettings() {
        _isEmailForwardingEnabled.value = prefs.getBoolean("email_forwarding_enabled", true)
    }

    // Sender Rules Management
    fun addSenderRule(name: String, patternString: String): Boolean {
        val rule = SenderRule(name = name.trim(), patternString = patternString.trim())
        if (!rule.isValidRegex()) return false

        val current = (_senderRules.value ?: emptyList()).toMutableList()
        current.add(rule)
        saveSenderRules(current)
        return true
    }

    fun removeSenderRule(id: String) {
        val current = (_senderRules.value ?: emptyList()).toMutableList()
        current.removeAll { it.id == id }
        saveSenderRules(current)
    }

    fun toggleSenderRule(id: String, isEnabled: Boolean) {
        val current = (_senderRules.value ?: emptyList()).map {
            if (it.id == id) it.copy(isEnabled = isEnabled) else it
        }
        saveSenderRules(current)
    }

    fun setSenderFilterEnabled(enabled: Boolean) {
        prefs.edit().putBoolean("sender_filter_enabled", enabled).apply()
        mainHandler.post {
            _isSenderFilterEnabled.value = enabled
        }
    }

    fun setSpecificRules(rules: List<SenderRule>) {
        saveSenderRules(rules)
    }

    private fun saveSenderRules(rules: List<SenderRule>) {
        try {
            val json = gson.toJson(rules)
            prefs.edit().putString("sender_rules", json).apply()
            mainHandler.post {
                _senderRules.value = rules
            }
        } catch (e: Exception) {
            Log.e("MessageRepository", "Error saving sender rules", e)
        }
    }

    private fun loadSenderRules() {
        try {
            _isSenderFilterEnabled.value = prefs.getBoolean("sender_filter_enabled", true)
            val json = prefs.getString("sender_rules", null)
            if (!json.isNullOrEmpty()) {
                val type = object : TypeToken<List<SenderRule>>() {}.type
                val rules: List<SenderRule> = gson.fromJson(json, type) ?: emptyList()
                _senderRules.value = rules
            } else {
                // Initial Default Rules specifically targeting HDFC Bank and PayZapp
                val defaults = listOf(
                    SenderRule(
                        name = "HDFC Bank",
                        patternString = "(?i).*HDFC.*"
                    ),
                    SenderRule(
                        name = "PayZapp",
                        patternString = "(?i).*PAYZAP.*"
                    )
                )
                saveSenderRules(defaults)
            }
        } catch (e: Exception) {
            Log.e("MessageRepository", "Error loading sender rules", e)
        }
    }

    private fun cleanRecentCache(now: Long) {
        val iterator = recentMessageCache.entries.iterator()
        while (iterator.hasNext()) {
            val entry = iterator.next()
            if (now - entry.value > 60000L) {
                iterator.remove()
            }
        }
    }

    fun clearAll() {
        storageScope.launch {
            store.clear()
            historyPageCache.clear()
            refreshCounts()
            mainHandler.post { _skippedSenderCount.value = 0 }
        }
    }

    fun getCustomKeywords(): List<String> {
        val raw = prefs.getString("custom_keywords", "") ?: ""
        return raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }
    }

    // App Inactivity & Catch-Up tracking
    fun getDaysSinceLastSession(): Int {
        val lastSession = prefs.getLong("last_session_timestamp", 0L)
        if (lastSession == 0L) return 0
        val diffMs = System.currentTimeMillis() - lastSession
        return (diffMs / (24L * 60L * 60L * 1000L)).toInt()
    }

    fun updateSessionTimestamp() {
        prefs.edit().putLong("last_session_timestamp", System.currentTimeMillis()).apply()
    }

    fun getLastCatchUpTimestamp(): Long = prefs.getLong("last_catchup_timestamp", 0L)

    fun recordCatchUpTimestamp() {
        prefs.edit().putLong("last_catchup_timestamp", System.currentTimeMillis()).apply()
    }

    companion object {
        const val SEVEN_DAYS_MS = 7L * 24L * 60L * 60L * 1000L
        private const val LEGACY_ENDPOINT = "https://cloud-mail-personal.sugusuganthan0000.workers.dev/forward"
        const val DEFAULT_ENDPOINT = "https://money-manager.meegonemad.qzz.io/api/ingest/sms"
        private const val DEFAULT_API_KEY = "sms_forwarder_sec_89df2a317bc"

        @Volatile
        private var instance: MessageRepository? = null

        fun getInstance(context: Context): MessageRepository {
            return instance ?: synchronized(this) {
                instance ?: MessageRepository(context.applicationContext).also { instance = it }
            }
        }
    }
}

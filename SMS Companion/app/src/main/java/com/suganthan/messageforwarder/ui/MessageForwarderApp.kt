package com.suganthan.messageforwarder.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.DynamicFeed
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.DynamicFeed
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Inbox
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.MailOutline
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.suganthan.messageforwarder.data.CapturedMessage
import com.suganthan.messageforwarder.data.MessageHistoryState
import com.suganthan.messageforwarder.data.MessageRepository
import com.suganthan.messageforwarder.data.MessageStatus
import com.suganthan.messageforwarder.ui.components.BentoStatRow
import com.suganthan.messageforwarder.ui.components.CatchUpDialog
import com.suganthan.messageforwarder.ui.components.ConfirmDialog
import com.suganthan.messageforwarder.ui.components.DayHeader
import com.suganthan.messageforwarder.ui.components.EmailSettingsDialog
import com.suganthan.messageforwarder.ui.components.EmptyState
import com.suganthan.messageforwarder.ui.components.EngineInfoBanner
import com.suganthan.messageforwarder.ui.components.FailureNotice
import com.suganthan.messageforwarder.ui.components.FilterPill
import com.suganthan.messageforwarder.ui.components.HowItWorksSheet
import com.suganthan.messageforwarder.ui.components.HubHeroCard
import com.suganthan.messageforwarder.ui.components.MessageCard
import com.suganthan.messageforwarder.ui.components.PermissionNotice
import com.suganthan.messageforwarder.ui.components.QuickActionStrip
import com.suganthan.messageforwarder.ui.components.RoundIconButton
import com.suganthan.messageforwarder.ui.components.ScreenHeader
import com.suganthan.messageforwarder.ui.components.SenderRulesContent
import com.suganthan.messageforwarder.ui.components.messageDayLabel
import com.suganthan.messageforwarder.ui.theme.appColors
import com.suganthan.messageforwarder.util.SmsCatchUpScanner
import kotlinx.coroutines.flow.distinctUntilChanged

enum class NavigationDestination(
    val label: String,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector
) {
    HUB("Hub", Icons.Rounded.Bolt, Icons.Outlined.Bolt),
    ACTIVITY("Activity", Icons.Rounded.DynamicFeed, Icons.Outlined.DynamicFeed),
    SETUP("Setup", Icons.Rounded.Tune, Icons.Outlined.Tune)
}

private enum class ActivityFilter(val label: String) {
    ALL("All"),
    SENT("Sent"),
    PENDING("Pending"),
    FAILED("Failed"),
    OTPS("OTP Vault")
}

@Composable
fun MessageForwarderApp(
    repository: MessageRepository,
    hasSmsPermission: Boolean,
    onRequestSmsPermission: () -> Unit
) {
    val context = LocalContext.current
    val colors = MaterialTheme.appColors

    var destinationName by rememberSaveable { mutableStateOf(NavigationDestination.HUB.name) }
    val destination = remember(destinationName) {
        NavigationDestination.values().firstOrNull { it.name == destinationName }
            ?: NavigationDestination.HUB
    }
    var activityFilterName by rememberSaveable { mutableStateOf(ActivityFilter.ALL.name) }

    var showClearConfirmDialog by remember { mutableStateOf(false) }
    var showInfoSheet by remember { mutableStateOf(false) }
    var showCatchUpSheet by remember { mutableStateOf(false) }
    var showEmailSettingsSheet by remember { mutableStateOf(false) }

    val capturedCount by repository.capturedCount.observeAsState(0)
    val filteredCount by repository.filteredCount.observeAsState(0)
    val forwardedCount by repository.forwardedCount.observeAsState(0)
    val failedForwardCount by repository.failedForwardCount.observeAsState(0)

    val senderRules by repository.senderRules.observeAsState(emptyList())
    val isSenderFilterEnabled by repository.isSenderFilterEnabled.observeAsState(true)
    val isEmailForwardingEnabled by repository.isEmailForwardingEnabled.observeAsState(true)
    val targetHost = remember { repository.getTargetEmail() }
    val activeRuleCount = senderRules.count { it.isEnabled }
    val onForwardMessage: (CapturedMessage) -> Unit = remember(repository) {
        { message -> repository.forwardMessage(message) }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .statusBarsPadding()
    ) {
        val stateHolder = rememberSaveableStateHolder()
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            stateHolder.SaveableStateProvider(destination.name) {
                when (destination) {
                    NavigationDestination.HUB -> HubScreen(
                        hasSmsPermission = hasSmsPermission,
                        capturedCount = capturedCount,
                        filteredCount = filteredCount,
                        forwardedCount = forwardedCount,
                        failedForwardCount = failedForwardCount,
                        isForwardingEnabled = isEmailForwardingEnabled,
                        isFilterEnabled = isSenderFilterEnabled,
                        activeRuleCount = activeRuleCount,
                        totalRuleCount = senderRules.size,
                        targetHost = targetHost,
                        onRequestSms = onRequestSmsPermission,
                        onToggleForwarding = { repository.setEmailForwardingEnabled(it) },
                        onCatchUpClick = { showCatchUpSheet = true },
                        onForwardAllClick = { repository.forwardAllPendingAndFailed() },
                        onWebhookClick = { showEmailSettingsSheet = true },
                        onInfoClick = { showInfoSheet = true },
                        onOpenForwarded = {
                            activityFilterName = ActivityFilter.SENT.name
                            destinationName = NavigationDestination.ACTIVITY.name
                        },
                        onOpenBlocked = {
                            activityFilterName = ActivityFilter.OTPS.name
                            destinationName = NavigationDestination.ACTIVITY.name
                        },
                        onOpenRules = {
                            destinationName = NavigationDestination.SETUP.name
                        }
                    )

                    NavigationDestination.ACTIVITY -> ActivityScreen(
                        repository = repository,
                        filterName = activityFilterName,
                        onFilterChange = { activityFilterName = it },
                        capturedCount = capturedCount,
                        forwardedCount = forwardedCount,
                        failedCount = failedForwardCount,
                        blockedCount = filteredCount,
                        onCatchUpClick = { showCatchUpSheet = true },
                        onForwardClick = onForwardMessage
                    )

                    NavigationDestination.SETUP -> SetupScreen(
                        rules = senderRules,
                        isFilterEnabled = isSenderFilterEnabled,
                        activeRuleCount = activeRuleCount,
                        onToggleFilter = { repository.setSenderFilterEnabled(it) },
                        onAddRule = { name, pattern -> repository.addSenderRule(name, pattern) },
                        onRemoveRule = { id -> repository.removeSenderRule(id) },
                        onToggleRule = { id, enabled -> repository.toggleSenderRule(id, enabled) },
                        onWebhookClick = { showEmailSettingsSheet = true },
                        onCatchUpClick = { showCatchUpSheet = true },
                        onInfoClick = { showInfoSheet = true },
                        onClearClick = { showClearConfirmDialog = true }
                    )
                }
            }
        }

        ExpressiveNavigationBar(
            selected = destination,
            badges = mapOf(
                NavigationDestination.ACTIVITY to failedForwardCount
            ),
            onSelect = { destinationName = it.name }
        )
    }

    if (showCatchUpSheet) {
        CatchUpDialog(
            daysSinceLastSession = repository.getDaysSinceLastSession(),
            lastCatchUpTimestamp = repository.getLastCatchUpTimestamp(),
            onDismiss = { showCatchUpSheet = false },
            onPerformCatchUp = { days ->
                SmsCatchUpScanner.performCatchUp(context, days, repository)
            }
        )
    }

    if (showEmailSettingsSheet) {
        EmailSettingsDialog(
            repository = repository,
            onDismiss = { showEmailSettingsSheet = false }
        )
    }

    if (showInfoSheet) {
        HowItWorksSheet(
            targetEmail = targetHost,
            onDismiss = { showInfoSheet = false }
        )
    }

    if (showClearConfirmDialog) {
        ConfirmDialog(
            title = "Clear message history?",
            message = "This removes every captured message and blocked OTP from this device. Your rules and delivery settings stay intact.",
            confirmLabel = "Clear all",
            onConfirm = {
                repository.clearAll()
                showClearConfirmDialog = false
            },
            onDismiss = { showClearConfirmDialog = false },
            icon = Icons.Rounded.DeleteOutline,
            destructive = true
        )
    }
}

@Composable
private fun HubScreen(
    hasSmsPermission: Boolean,
    capturedCount: Int,
    filteredCount: Int,
    forwardedCount: Int,
    failedForwardCount: Int,
    isForwardingEnabled: Boolean,
    isFilterEnabled: Boolean,
    activeRuleCount: Int,
    totalRuleCount: Int,
    targetHost: String,
    onRequestSms: () -> Unit,
    onToggleForwarding: (Boolean) -> Unit,
    onCatchUpClick: () -> Unit,
    onForwardAllClick: () -> Unit,
    onWebhookClick: () -> Unit,
    onInfoClick: () -> Unit,
    onOpenForwarded: () -> Unit,
    onOpenBlocked: () -> Unit,
    onOpenRules: () -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 12.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            ScreenHeader(
                title = "SMS Hub",
                subtitle = if (capturedCount == 0 && filteredCount == 0) {
                    "Real-time transaction ingestion"
                } else {
                    "$capturedCount captured · $forwardedCount delivered · $filteredCount blocked"
                },
                trailing = {
                    RoundIconButton(
                        icon = Icons.Rounded.Info,
                        contentDescription = "How it works",
                        onClick = onInfoClick
                    )
                }
            )
        }

        if (!hasSmsPermission) {
            item {
                PermissionNotice(
                    onRequestSms = onRequestSms,
                    modifier = Modifier.padding(horizontal = 20.dp)
                )
            }
        }

        item {
            HubHeroCard(
                hasSmsPermission = hasSmsPermission,
                isForwardingEnabled = isForwardingEnabled,
                forwardTarget = targetHost,
                onToggleForwarding = onToggleForwarding,
                modifier = Modifier.padding(horizontal = 20.dp)
            )
        }

        item {
            BentoStatRow(
                forwardedCount = forwardedCount,
                capturedCount = capturedCount,
                blockedCount = filteredCount,
                onOpenForwarded = onOpenForwarded,
                onOpenBlocked = onOpenBlocked,
                modifier = Modifier.padding(horizontal = 20.dp)
            )
        }

        if (failedForwardCount > 0) {
            item {
                FailureNotice(
                    failedCount = failedForwardCount,
                    onRetry = onForwardAllClick,
                    modifier = Modifier.padding(horizontal = 20.dp)
                )
            }
        }

        item {
            QuickActionStrip(
                onCatchUpClick = onCatchUpClick,
                onForwardAllClick = onForwardAllClick,
                onWebhookClick = onWebhookClick,
                modifier = Modifier.padding(horizontal = 20.dp)
            )
        }

        item {
            EngineInfoBanner(
                activeRuleCount = activeRuleCount,
                totalRuleCount = totalRuleCount,
                isFilterEnabled = isFilterEnabled,
                onOpenRules = onOpenRules,
                modifier = Modifier.padding(horizontal = 20.dp)
            )
        }
    }
}

@Composable
private fun ActivityScreen(
    repository: MessageRepository,
    filterName: String,
    onFilterChange: (String) -> Unit,
    capturedCount: Int,
    forwardedCount: Int,
    failedCount: Int,
    blockedCount: Int,
    onCatchUpClick: () -> Unit,
    onForwardClick: (CapturedMessage) -> Unit
) {
    val filter = ActivityFilter.values().firstOrNull { it.name == filterName } ?: ActivityFilter.ALL
    val isOtp = filter == ActivityFilter.OTPS
    val status = when (filter) {
        ActivityFilter.ALL -> null
        ActivityFilter.SENT -> MessageStatus.FORWARDED_EMAIL_SUCCESS
        ActivityFilter.PENDING -> MessageStatus.CAPTURED_READY_FOR_EMAIL
        ActivityFilter.FAILED -> MessageStatus.FORWARD_EMAIL_FAILED
        ActivityFilter.OTPS -> null
    }

    val history = requestedHistory(repository, otp = isOtp, status = status)
    val messages = history.messages
    val groupedMessages = remember(messages) { messages.groupBy { messageDayLabel(it.timestamp) } }
    val pendingCount = (capturedCount - forwardedCount - failedCount).coerceAtLeast(0)
    val filterCounts = mapOf(
        ActivityFilter.ALL to capturedCount,
        ActivityFilter.SENT to forwardedCount,
        ActivityFilter.PENDING to pendingCount,
        ActivityFilter.FAILED to failedCount,
        ActivityFilter.OTPS to blockedCount
    )

    val listState = rememberLazyListState()
    LaunchedEffect(filterName) { listState.scrollToItem(0) }
    LoadHistoryOnScroll(repository, listState, history)

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 12.dp, bottom = 16.dp)
    ) {
        item {
            ScreenHeader(
                title = "Activity",
                subtitle = if (isOtp) {
                    "$blockedCount verification codes kept on device"
                } else {
                    "$capturedCount captured · auto-pruned after 7 days"
                }
            )
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                ActivityFilter.values().forEach { option ->
                    FilterPill(
                        label = option.label,
                        selected = filter == option,
                        onClick = { onFilterChange(option.name) },
                        count = filterCounts[option]
                    )
                }
            }
        }

        if (messages.isEmpty() && !history.isLoading && history.error == null) {
            item {
                EmptyState(
                    icon = Icons.Rounded.Inbox,
                    title = if (isOtp) "OTP vault is empty" else "No matching messages",
                    message = if (isOtp) {
                        "One-time passwords are stopped before leaving this device."
                    } else {
                        "Captured bank and UPI alerts will appear here."
                    },
                    actionLabel = if (filter == ActivityFilter.ALL || isOtp) "Sync Inbox" else "Show All",
                    actionIcon = if (filter == ActivityFilter.ALL || isOtp) Icons.Rounded.History else null,
                    onAction = {
                        if (filter == ActivityFilter.ALL || isOtp) {
                            onCatchUpClick()
                        } else {
                            onFilterChange(ActivityFilter.ALL.name)
                        }
                    }
                )
            }
        } else {
            messageGroups(groupedMessages, if (isOtp) null else onForwardClick)
        }
        historyFooter(history, repository)
    }
}

@Composable
private fun SetupScreen(
    rules: List<com.suganthan.messageforwarder.data.SenderRule>,
    isFilterEnabled: Boolean,
    activeRuleCount: Int,
    onToggleFilter: (Boolean) -> Unit,
    onAddRule: (String, String) -> Boolean,
    onRemoveRule: (String) -> Unit,
    onToggleRule: (String, Boolean) -> Unit,
    onWebhookClick: () -> Unit,
    onCatchUpClick: () -> Unit,
    onInfoClick: () -> Unit,
    onClearClick: () -> Unit
) {
    val colors = MaterialTheme.appColors
    Column(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.weight(1f)) {
            SenderRulesContent(
                rules = rules,
                isFilterEnabled = isFilterEnabled,
                onToggleFilter = onToggleFilter,
                onAddRule = onAddRule,
                onRemoveRule = onRemoveRule,
                onToggleRule = onToggleRule,
                header = {
                    Column {
                        Spacer(Modifier.height(12.dp))
                        ScreenHeader(
                            title = "Setup",
                            subtitle = "$activeRuleCount of ${rules.size} sender rules active"
                        )
                        Surface(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp),
                            shape = RoundedCornerShape(24.dp),
                            color = colors.surfaceMuted
                        ) {
                            Column(modifier = Modifier.padding(6.dp)) {
                                SetupRow(
                                    icon = Icons.Rounded.MailOutline,
                                    label = "Webhook Endpoint & Key",
                                    tint = colors.accent,
                                    onClick = onWebhookClick
                                )
                                SetupRow(
                                    icon = Icons.Rounded.History,
                                    label = "Sync Past 7 Days",
                                    tint = colors.textPrimary,
                                    onClick = onCatchUpClick
                                )
                                SetupRow(
                                    icon = Icons.Rounded.Info,
                                    label = "How Forwarding Works",
                                    tint = colors.textPrimary,
                                    onClick = onInfoClick
                                )
                                SetupRow(
                                    icon = Icons.Rounded.DeleteOutline,
                                    label = "Clear Local History",
                                    tint = colors.danger,
                                    onClick = onClearClick
                                )
                            }
                        }
                    }
                }
            )
        }
    }
}

@Composable
private fun SetupRow(
    icon: ImageVector,
    label: String,
    tint: Color,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = tint,
            modifier = Modifier.size(19.dp)
        )
        Spacer(Modifier.width(12.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
            color = tint
        )
    }
}

@Composable
private fun requestedHistory(
    repository: MessageRepository,
    otp: Boolean,
    status: MessageStatus? = null
): MessageHistoryState {
    DisposableEffect(repository, otp, status) {
        val token = repository.requestHistory(otp, status)
        onDispose { repository.releaseHistory(token) }
    }
    val history by repository.history.collectAsStateWithLifecycle()
    return history
}

@Composable
private fun LoadHistoryOnScroll(
    repository: MessageRepository,
    listState: LazyListState,
    history: MessageHistoryState
) {
    LaunchedEffect(repository, listState, history.messages.size, history.isLoading, history.hasMore, history.error) {
        if (history.isLoading || !history.hasMore || history.error != null) return@LaunchedEffect
        snapshotFlow {
            val layout = listState.layoutInfo
            layout.totalItemsCount > 0 &&
                (layout.visibleItemsInfo.lastOrNull()?.index ?: -1) >= layout.totalItemsCount - 3
        }.distinctUntilChanged().collect { nearEnd ->
            if (nearEnd) repository.loadMoreHistory()
        }
    }
}

private fun LazyListScope.historyFooter(history: MessageHistoryState, repository: MessageRepository) {
    if (history.isLoading) {
        item(key = "history-loading") {
            Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(Modifier.size(24.dp), color = MaterialTheme.appColors.accent)
            }
        }
    }
    history.error?.let { error ->
        item(key = "history-error") {
            EmptyState(
                Icons.Rounded.Inbox,
                "Couldn't load messages",
                error,
                actionLabel = "Try again",
                onAction = { repository.retryHistory() }
            )
        }
    }
}

private fun LazyListScope.messageGroups(
    groupedMessages: Map<String, List<CapturedMessage>>,
    onForwardClick: ((CapturedMessage) -> Unit)?
) {
    groupedMessages.forEach { (label, dayMessages) ->
        item(key = "day-$label", contentType = "day-header") {
            DayHeader(label = label, count = dayMessages.size)
        }
        items(
            items = dayMessages,
            key = { it.id },
            contentType = { "message" }
        ) { message ->
            MessageCard(
                message = message,
                onForwardClick = onForwardClick
            )
        }
    }
}

@Composable
private fun ExpressiveNavigationBar(
    selected: NavigationDestination,
    badges: Map<NavigationDestination, Int>,
    onSelect: (NavigationDestination) -> Unit
) {
    val colors = MaterialTheme.appColors

    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = colors.surfaceMuted
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            NavigationDestination.values().forEach { destination ->
                val isSelected = selected == destination
                val badgeCount = badges[destination] ?: 0
                val pillColor = if (isSelected) colors.accentSoft else Color.Transparent
                val iconColor = if (isSelected) colors.accent else colors.textSecondary
                val labelColor = if (isSelected) colors.textPrimary else colors.textTertiary

                Column(
                    modifier = Modifier
                        .weight(1f)
                        .clip(CircleShape)
                        .clickable { onSelect(destination) }
                        .padding(vertical = 2.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(pillColor)
                            .padding(horizontal = 20.dp, vertical = 6.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = if (isSelected) destination.selectedIcon else destination.unselectedIcon,
                            contentDescription = destination.label,
                            tint = iconColor,
                            modifier = Modifier.size(21.dp)
                        )
                        if (badgeCount > 0) {
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .offset(x = 9.dp, y = (-3).dp)
                                    .size(15.dp)
                                    .clip(CircleShape)
                                    .background(colors.danger),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = if (badgeCount > 99) "99" else badgeCount.toString(),
                                    fontSize = 7.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = colors.onAccent
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(3.dp))
                    Text(
                        text = destination.label,
                        fontSize = 11.sp,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                        color = labelColor
                    )
                }
            }
        }
    }
}

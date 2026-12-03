package com.suganthan.messageforwarder.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.FilterAlt
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.suganthan.messageforwarder.data.SenderRule
import com.suganthan.messageforwarder.ui.theme.appColors
import java.util.regex.Pattern

@Composable
fun SenderRulesContent(
    rules: List<SenderRule>,
    isFilterEnabled: Boolean,
    onToggleFilter: (Boolean) -> Unit,
    onAddRule: (name: String, pattern: String) -> Boolean,
    onRemoveRule: (id: String) -> Unit,
    onToggleRule: (id: String, isEnabled: Boolean) -> Unit,
    modifier: Modifier = Modifier,
    header: (@Composable () -> Unit)? = null
) {
    var showAddSheet by remember { mutableStateOf(false) }
    val activeCount = rules.count { it.isEnabled }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 0.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        header?.let { headerContent ->
            item { headerContent() }
        }

        item {
            FilterMasterCard(
                isFilterEnabled = isFilterEnabled,
                onToggleFilter = onToggleFilter,
                modifier = Modifier.padding(horizontal = 22.dp)
            )
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 22.dp, end = 22.dp, top = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                SectionLabel(
                    text = if (rules.isEmpty()) "Rules" else "Rules · $activeCount active"
                )
                Spacer(Modifier.weight(1f))
                SoftActionButton(
                    text = "New rule",
                    icon = Icons.Rounded.Add,
                    onClick = { showAddSheet = true },
                    height = 36.dp
                )
            }
        }

        item {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 22.dp),
                shape = RoundedCornerShape(22.dp),
                color = MaterialTheme.appColors.surface,
                border = BorderStroke(1.dp, MaterialTheme.appColors.border)
            ) {
                if (rules.isEmpty()) {
                    EmptyState(
                        icon = Icons.Rounded.FilterAlt,
                        title = "No rules yet",
                        message = "Add a sender pattern to start capturing only the messages you care about.",
                        modifier = Modifier.padding(vertical = 4.dp)
                    )
                } else {
                    Column {
                        rules.forEachIndexed { index, rule ->
                            SenderRuleRow(
                                rule = rule,
                                onToggle = { enabled -> onToggleRule(rule.id, enabled) },
                                onDelete = { onRemoveRule(rule.id) }
                            )
                            if (index != rules.lastIndex) {
                                HorizontalDivider(
                                    modifier = Modifier.padding(start = 64.dp, end = 14.dp),
                                    thickness = 1.dp,
                                    color = MaterialTheme.appColors.border
                                )
                            }
                        }
                    }
                }
            }
        }

        item {
            Text(
                text = "Rules are matched against the sender header before an SMS is captured. Patterns use standard Java regex and are case-insensitive.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.appColors.textTertiary,
                modifier = Modifier.padding(horizontal = 26.dp, vertical = 4.dp)
            )
        }
    }

    if (showAddSheet) {
        AddSenderRuleSheet(
            onDismiss = { showAddSheet = false },
            onAdd = { name, pattern ->
                val success = onAddRule(name, pattern)
                if (success) showAddSheet = false
                success
            }
        )
    }
}

@Composable
private fun FilterMasterCard(
    isFilterEnabled: Boolean,
    onToggleFilter: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = MaterialTheme.appColors
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = colors.surface,
        border = BorderStroke(1.dp, colors.border)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(15.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(13.dp))
                    .background(if (isFilterEnabled) colors.accentSoft else colors.warningSoft),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Tune,
                    contentDescription = null,
                    tint = if (isFilterEnabled) colors.accent else colors.warning,
                    modifier = Modifier.size(19.dp)
                )
            }
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Sender filtering",
                    style = MaterialTheme.typography.titleMedium,
                    color = colors.textPrimary
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = if (isFilterEnabled) {
                        "Only matching senders are captured."
                    } else {
                        "Filtering is off. Every SMS is evaluated."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary
                )
            }
            Spacer(Modifier.width(8.dp))
            Switch(
                checked = isFilterEnabled,
                onCheckedChange = onToggleFilter,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = colors.onAccent,
                    checkedTrackColor = colors.accent,
                    checkedBorderColor = colors.accent,
                    uncheckedThumbColor = colors.textTertiary,
                    uncheckedTrackColor = colors.surfaceSunken,
                    uncheckedBorderColor = colors.borderStrong
                )
            )
        }
    }
}

@Composable
private fun SenderRuleRow(
    rule: SenderRule,
    onToggle: (Boolean) -> Unit,
    onDelete: () -> Unit
) {
    val colors = MaterialTheme.appColors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 13.dp, end = 6.dp, top = 11.dp, bottom = 11.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(38.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(if (rule.isEnabled) colors.accentSoft else colors.surfaceMuted),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = ".*",
                style = MaterialTheme.typography.bodySmall.copy(
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.sp
                ),
                fontSize = 12.sp,
                color = if (rule.isEnabled) colors.accent else colors.textTertiary
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = rule.name,
                    style = MaterialTheme.typography.titleSmall,
                    color = if (rule.isEnabled) colors.textPrimary else colors.textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                if (!rule.isEnabled) {
                    Spacer(Modifier.width(6.dp))
                    Pill(
                        text = "OFF",
                        containerColor = colors.surfaceMuted,
                        contentColor = colors.textTertiary
                    )
                }
            }
            Spacer(Modifier.height(3.dp))
            Text(
                text = rule.patternString,
                style = MaterialTheme.typography.bodySmall.copy(
                    fontFamily = FontFamily.Monospace,
                    letterSpacing = 0.sp
                ),
                fontSize = 10.sp,
                color = colors.textTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        Switch(
            checked = rule.isEnabled,
            onCheckedChange = onToggle,
            colors = SwitchDefaults.colors(
                checkedThumbColor = colors.onAccent,
                checkedTrackColor = colors.accent,
                checkedBorderColor = colors.accent,
                uncheckedThumbColor = colors.textTertiary,
                uncheckedTrackColor = colors.surfaceSunken,
                uncheckedBorderColor = colors.borderStrong
            )
        )
        IconButton(
            onClick = onDelete,
            modifier = Modifier.size(34.dp)
        ) {
            Icon(
                imageVector = Icons.Rounded.DeleteOutline,
                contentDescription = "Delete ${rule.name}",
                tint = colors.textTertiary,
                modifier = Modifier.size(18.dp)
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun AddSenderRuleSheet(
    onDismiss: () -> Unit,
    onAdd: (name: String, pattern: String) -> Boolean
) {
    val colors = MaterialTheme.appColors
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var nameInput by remember { mutableStateOf("") }
    var patternInput by remember { mutableStateOf("") }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val presets = remember {
        listOf(
            "HDFC Bank" to "(?i).*HDFC.*",
            "PayZapp" to "(?i).*PAYZAPP.*",
            "Major banks" to "(?i).*(HDFC|SBI|ICICI|AXIS|KOTAK|PNB).*",
            "Card alerts" to "(?i).*(CARD|SPEND|TXN).*"
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = colors.surface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        dragHandle = { BottomSheetDefaults.DragHandle(color = colors.borderStrong) }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(start = 24.dp, end = 24.dp, bottom = 28.dp)
        ) {
            SheetHeader(
                icon = Icons.Rounded.FilterAlt,
                title = "New sender rule",
                subtitle = "Capture only messages from senders you trust."
            )
            Spacer(Modifier.height(22.dp))

            AppTextField(
                value = nameInput,
                onValueChange = {
                    nameInput = it
                    errorMessage = null
                },
                label = "Rule name",
                placeholder = "HDFC Bank",
                isError = errorMessage != null
            )
            Spacer(Modifier.height(12.dp))
            AppTextField(
                value = patternInput,
                onValueChange = {
                    patternInput = it
                    errorMessage = null
                },
                label = "Regex pattern",
                placeholder = "(?i).*HDFC.*",
                monospace = true,
                isError = errorMessage != null
            )

            errorMessage?.let {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = it,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.danger
                )
            }

            Spacer(Modifier.height(18.dp))
            SectionLabel("Quick presets")
            Spacer(Modifier.height(9.dp))
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                presets.forEach { (name, pattern) ->
                    ChoiceChip(
                        label = name,
                        selected = nameInput == name && patternInput == pattern,
                        onClick = {
                            nameInput = name
                            patternInput = pattern
                            errorMessage = null
                        }
                    )
                }
            }

            Spacer(Modifier.height(24.dp))
            PrimaryButton(
                text = "Add rule",
                icon = Icons.Rounded.Add,
                enabled = nameInput.isNotBlank() && patternInput.isNotBlank(),
                onClick = {
                    val trimmedName = nameInput.trim()
                    val trimmedPattern = patternInput.trim()
                    when {
                        trimmedName.isEmpty() -> errorMessage = "Give this rule a name."
                        trimmedPattern.isEmpty() -> errorMessage = "Enter a regex pattern to match."
                        else -> {
                            val valid = try {
                                Pattern.compile(trimmedPattern)
                                true
                            } catch (e: Exception) {
                                false
                            }
                            if (!valid) {
                                errorMessage = "That regex isn't valid. Check the syntax and try again."
                            } else {
                                val saved = onAdd(trimmedName, trimmedPattern)
                                if (!saved) {
                                    errorMessage = "This rule couldn't be saved. Try a different pattern."
                                }
                            }
                        }
                    }
                }
            )
        }
    }
}

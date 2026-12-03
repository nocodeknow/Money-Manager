package com.suganthan.messageforwarder.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.suganthan.messageforwarder.ui.theme.appColors
import com.suganthan.messageforwarder.util.CatchUpResult
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)
@Composable
fun CatchUpDialog(
    daysSinceLastSession: Int = 0,
    lastCatchUpTimestamp: Long = 0L,
    onDismiss: () -> Unit,
    onPerformCatchUp: suspend (days: Int) -> CatchUpResult
) {
    val colors = MaterialTheme.appColors
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()

    var selectedDays by remember { mutableStateOf(7) }
    var customDaysText by remember { mutableStateOf("7") }
    var isScanning by remember { mutableStateOf(false) }
    var scanResult by remember { mutableStateOf<CatchUpResult?>(null) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(
        onDismissRequest = { if (!isScanning) onDismiss() },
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
                icon = Icons.Rounded.History,
                title = "Catch-up",
                subtitle = "Pull in messages that arrived while the app was closed."
            )

            Spacer(Modifier.height(16.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.surfaceMuted)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.History,
                    contentDescription = null,
                    tint = colors.textTertiary,
                    modifier = Modifier.size(14.dp)
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (lastCatchUpTimestamp > 0L) {
                        "Last synced ${SimpleDateFormat("d MMM, HH:mm", Locale.getDefault()).format(Date(lastCatchUpTimestamp))}"
                    } else {
                        "Catch-up has not run yet"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary
                )
            }

            if (daysSinceLastSession > 0) {
                Spacer(Modifier.height(10.dp))
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = colors.accentSoft
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 12.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Info,
                            contentDescription = null,
                            tint = colors.accent,
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "You were away for $daysSinceLastSession day${if (daysSinceLastSession == 1) "" else "s"}.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(onClick = {
                            selectedDays = daysSinceLastSession.coerceIn(1, 365)
                            customDaysText = selectedDays.toString()
                        }) {
                            Text(
                                text = "Use ${daysSinceLastSession}d",
                                style = MaterialTheme.typography.labelMedium,
                                color = colors.accent
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(20.dp))
            SectionLabel("Lookback window")
            Spacer(Modifier.height(10.dp))
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf(1, 3, 7, 14, 30).forEach { days ->
                    ChoiceChip(
                        label = if (days == 7) "7 days" else "${days}d",
                        selected = selectedDays == days,
                        onClick = {
                            selectedDays = days
                            customDaysText = days.toString()
                        }
                    )
                }
            }

            Spacer(Modifier.height(12.dp))
            AppTextField(
                value = customDaysText,
                onValueChange = { input ->
                    val filtered = input.filter { it.isDigit() }.take(3)
                    customDaysText = filtered
                    val parsed = filtered.toIntOrNull()
                    if (parsed != null && parsed > 0) {
                        selectedDays = parsed.coerceAtMost(365)
                    }
                },
                label = "Custom days",
                placeholder = "e.g. 7, 10, 30",
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
            )

            Spacer(Modifier.height(20.dp))
            if (isScanning) {
                InlineLoading(
                    progressColor = colors.accent,
                    label = "Scanning $selectedDays day${if (selectedDays == 1) "" else "s"} of SMS…"
                )
                Spacer(Modifier.height(14.dp))
            }

            scanResult?.let { result ->
                CatchUpSummary(result = result)
                Spacer(Modifier.height(16.dp))
            }

            errorMessage?.let {
                Text(
                    text = it,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.danger,
                    modifier = Modifier.padding(bottom = 12.dp)
                )
            }

            PrimaryButton(
                text = when {
                    scanResult != null -> "Done"
                    isScanning -> "Scanning…"
                    else -> "Start catch-up"
                },
                icon = if (scanResult == null) Icons.Rounded.Sync else null,
                enabled = !isScanning,
                onClick = {
                    if (scanResult != null) {
                        onDismiss()
                    } else {
                        scope.launch {
                            isScanning = true
                            errorMessage = null
                            try {
                                scanResult = onPerformCatchUp(selectedDays)
                            } catch (e: Exception) {
                                errorMessage = "Catch-up couldn't finish. Please try again."
                            } finally {
                                isScanning = false
                            }
                        }
                    }
                }
            )
        }
    }
}

@Composable
private fun CatchUpSummary(result: CatchUpResult) {
    val colors = MaterialTheme.appColors
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = colors.surfaceMuted,
        border = BorderStroke(1.dp, colors.border)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(15.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(26.dp)
                        .clip(CircleShape)
                        .background(colors.successSoft),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.CheckCircle,
                        contentDescription = null,
                        tint = colors.success,
                        modifier = Modifier.size(15.dp)
                    )
                }
                Spacer(Modifier.width(9.dp))
                Text(
                    text = "Scanned ${result.lookbackDays} day${if (result.lookbackDays == 1) "" else "s"}",
                    style = MaterialTheme.typography.titleSmall,
                    color = colors.textPrimary
                )
            }
            Spacer(Modifier.height(12.dp))
            SummaryRow("Messages scanned", result.totalScanned)
            SummaryRow("From HDFC & PayZapp", result.matchedSendersCount)
            SummaryRow(
                label = "New captures",
                value = result.newCapturedCount,
                color = colors.success
            )
            SummaryRow(
                label = "OTP blocked",
                value = result.newBlockedOtpsCount,
                color = colors.danger
            )
            SummaryRow(
                label = "Duplicates skipped",
                value = result.duplicatesSkippedCount,
                color = colors.textTertiary
            )
        }
    }
}

@Composable
private fun SummaryRow(
    label: String,
    value: Int,
    color: Color = Color.Unspecified
) {
    val colors = MaterialTheme.appColors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = colors.textSecondary,
            modifier = Modifier.weight(1f)
        )
        Text(
            text = value.toString(),
            style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
            color = if (color == Color.Unspecified) colors.textPrimary else color
        )
    }
}

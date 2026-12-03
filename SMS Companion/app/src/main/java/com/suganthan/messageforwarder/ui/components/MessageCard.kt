package com.suganthan.messageforwarder.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.suganthan.messageforwarder.data.CapturedMessage
import com.suganthan.messageforwarder.data.MessageSource
import com.suganthan.messageforwarder.data.MessageStatus
import com.suganthan.messageforwarder.ui.theme.appColors
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun MessageCard(
    message: CapturedMessage,
    modifier: Modifier = Modifier,
    onForwardClick: ((CapturedMessage) -> Unit)? = null
) {
    val colors = MaterialTheme.appColors
    var expanded by remember(message.id) { mutableStateOf(false) }

    val displayName = message.matchedSenderRule
        ?.substringBefore(" (")
        ?.takeIf { it.isNotBlank() }
        ?: message.sender
    val timeLabel = remember(message.timestamp) { messageTimeLabel(message.timestamp) }

    val statusTint: Color
    val statusSoft: Color
    val statusLabel: String
    val statusIcon = when {
        message.isOtp -> {
            statusTint = colors.danger
            statusSoft = colors.dangerSoft
            statusLabel = "OTP Blocked"
            Icons.Rounded.Lock
        }
        message.status == MessageStatus.FORWARDED_EMAIL_SUCCESS -> {
            statusTint = colors.success
            statusSoft = colors.successSoft
            statusLabel = "Delivered"
            Icons.Rounded.CheckCircle
        }
        message.status == MessageStatus.FORWARD_EMAIL_FAILED -> {
            statusTint = colors.danger
            statusSoft = colors.dangerSoft
            statusLabel = "Failed"
            Icons.Rounded.ErrorOutline
        }
        else -> {
            statusTint = colors.warning
            statusSoft = colors.warningSoft
            statusLabel = "Pending"
            Icons.Rounded.Schedule
        }
    }

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(22.dp))
            .clickable { expanded = !expanded },
        shape = RoundedCornerShape(22.dp),
        color = colors.surfaceMuted
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min)
                .padding(14.dp)
        ) {
            Box(
                modifier = Modifier
                    .width(4.dp)
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(statusTint)
            )
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = displayName,
                        style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                        color = colors.textPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (message.source == MessageSource.SIMULATED_TEST) {
                        Spacer(Modifier.width(6.dp))
                        Pill(
                            text = "TEST",
                            containerColor = colors.accentSoft,
                            contentColor = colors.accent
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = timeLabel,
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = FontFamily.Monospace,
                            letterSpacing = 0.sp
                        ),
                        color = colors.textTertiary
                    )
                }

                Spacer(Modifier.height(5.dp))

                Text(
                    text = message.body,
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.textSecondary,
                    maxLines = if (expanded) Int.MAX_VALUE else 2,
                    overflow = TextOverflow.Ellipsis
                )

                Spacer(Modifier.height(10.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Surface(
                        shape = CircleShape,
                        color = statusSoft
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = statusIcon,
                                contentDescription = null,
                                tint = statusTint,
                                modifier = Modifier.size(12.dp)
                            )
                            Spacer(Modifier.width(5.dp))
                            Text(
                                text = statusLabel,
                                style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.2.sp),
                                color = statusTint
                            )
                        }
                    }

                    if (!message.isOtp &&
                        onForwardClick != null &&
                        message.status != MessageStatus.FORWARDED_EMAIL_SUCCESS
                    ) {
                        Surface(
                            modifier = Modifier
                                .clip(CircleShape)
                                .clickable { onForwardClick(message) },
                            shape = CircleShape,
                            color = colors.accentSoft
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Send,
                                    contentDescription = null,
                                    tint = colors.accent,
                                    modifier = Modifier.size(12.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = if (message.status == MessageStatus.FORWARD_EMAIL_FAILED) "Retry" else "Send",
                                    style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.2.sp),
                                    color = colors.accent
                                )
                            }
                        }
                    } else if (expanded) {
                        Text(
                            text = message.sender,
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = FontFamily.Monospace,
                                letterSpacing = 0.sp
                            ),
                            color = colors.textTertiary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                if (expanded && !message.forwardError.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = message.forwardError,
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.danger
                    )
                }
            }
        }
    }
}

@Composable
fun DayHeader(
    label: String,
    count: Int,
    modifier: Modifier = Modifier
) {
    val colors = MaterialTheme.appColors
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(start = 24.dp, end = 24.dp, top = 16.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = colors.textSecondary
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text = count.toString(),
            style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.sp),
            color = colors.textTertiary
        )
    }
}

private val TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.getDefault())
private val DAY_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("EEEE, d MMMM", Locale.getDefault())

fun messageTimeLabel(timestamp: Long): String {
    return Instant.ofEpochMilli(timestamp).atZone(ZoneId.systemDefault()).format(TIME_FORMATTER)
}

fun messageDayLabel(timestamp: Long): String {
    val zone = ZoneId.systemDefault()
    val today = LocalDate.now(zone)
    val targetDate = Instant.ofEpochMilli(timestamp).atZone(zone).toLocalDate()
    return when (targetDate) {
        today -> "Today"
        today.minusDays(1) -> "Yesterday"
        else -> targetDate.format(DAY_FORMATTER)
    }
}

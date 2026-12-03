package com.suganthan.messageforwarder.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.FilterAlt
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Message
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.suganthan.messageforwarder.ui.theme.appColors

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HowItWorksSheet(
    targetEmail: String,
    onDismiss: () -> Unit
) {
    val colors = MaterialTheme.appColors
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    val steps = listOf(
        InfoStep(
            icon = Icons.Rounded.Message,
            title = "Carrier SMS",
            description = "Reads incoming SMS directly from the carrier. No notification access is used."
        ),
        InfoStep(
            icon = Icons.Rounded.FilterAlt,
            title = "Sender rules",
            description = "Only senders matching an active regex rule are allowed through."
        ),
        InfoStep(
            icon = Icons.Rounded.Shield,
            title = "OTP shield",
            description = "Verification codes are detected first and blocked before delivery."
        ),
        InfoStep(
            icon = Icons.Rounded.Send,
            title = "Agent delivery",
            description = "Clean alerts are posted to $targetEmail through your private webhook."
        )
    )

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
                icon = Icons.Rounded.Info,
                title = "How it works",
                subtitle = "A short, private path from carrier SMS to your agent."
            )

            Spacer(Modifier.height(20.dp))
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = colors.surfaceMuted,
                border = BorderStroke(1.dp, colors.border)
            ) {
                Column {
                    steps.forEachIndexed { index, step ->
                        InfoStepRow(step)
                        if (index != steps.lastIndex) {
                            HorizontalDivider(
                                modifier = Modifier.padding(start = 58.dp, end = 14.dp),
                                thickness = 1.dp,
                                color = colors.border
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.Lock,
                    contentDescription = null,
                    tint = colors.textTertiary,
                    modifier = Modifier.size(13.dp)
                )
                Spacer(Modifier.width(7.dp))
                Text(
                    text = "Settings and blocked messages stay on this device.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary
                )
            }

            Spacer(Modifier.height(22.dp))
            PrimaryButton(
                text = "Got it",
                onClick = onDismiss
            )
        }
    }
}

@Composable
private fun InfoStepRow(step: InfoStep) {
    val colors = MaterialTheme.appColors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 13.dp),
        verticalAlignment = Alignment.Top
    ) {
        Box(
            modifier = Modifier
                .size(32.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(colors.surface),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = step.icon,
                contentDescription = null,
                tint = colors.accent,
                modifier = Modifier.size(16.dp)
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = step.title,
                style = MaterialTheme.typography.titleSmall,
                color = colors.textPrimary
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = step.description,
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary
            )
        }
    }
}

private data class InfoStep(
    val icon: ImageVector,
    val title: String,
    val description: String
)

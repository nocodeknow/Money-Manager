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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AlternateEmail
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.MailOutline
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.suganthan.messageforwarder.data.MessageRepository
import com.suganthan.messageforwarder.ui.theme.appColors
import com.suganthan.messageforwarder.util.ForwardResult
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EmailSettingsDialog(
    repository: MessageRepository,
    onDismiss: () -> Unit
) {
    val colors = MaterialTheme.appColors
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()

    var isEnabled by remember { mutableStateOf(repository.isEmailForwardingEnabled.value ?: true) }
    var endpoint by remember { mutableStateOf(repository.getForwardingEndpoint()) }
    var apiKey by remember { mutableStateOf(repository.getForwardingApiKey()) }
    var showSecret by remember { mutableStateOf(false) }
    val targetEmail = remember { repository.getTargetEmail() }

    var isSendingTest by remember { mutableStateOf(false) }
    var testResult by remember { mutableStateOf<ForwardResult?>(null) }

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
                icon = Icons.Rounded.MailOutline,
                title = "Webhook delivery",
                subtitle = "Captured alerts are posted directly to Money Manager's ingestion endpoint."
            )

            Spacer(Modifier.height(20.dp))
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = colors.surfaceMuted,
                border = BorderStroke(1.dp, colors.border)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Auto-forward",
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.textPrimary
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "Deliver new messages in real time.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary
                        )
                    }
                    Switch(
                        checked = isEnabled,
                        onCheckedChange = {
                            isEnabled = it
                            repository.setEmailForwardingEnabled(it)
                        },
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

            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(colors.surfaceMuted)
                    .padding(horizontal = 13.dp, vertical = 11.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(colors.accentSoft),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AlternateEmail,
                        contentDescription = null,
                        tint = colors.accent,
                        modifier = Modifier.size(15.dp)
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "INGESTION HOST",
                        style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 1.sp),
                        color = colors.textTertiary
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = targetEmail,
                        style = MaterialTheme.typography.bodySmall.copy(
                            fontFamily = FontFamily.Monospace,
                            letterSpacing = 0.sp
                        ),
                        fontSize = 11.sp,
                        color = colors.textPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Spacer(Modifier.height(18.dp))
            AppTextField(
                value = endpoint,
                onValueChange = {
                    endpoint = it
                    repository.setForwardingEndpoint(it)
                },
                label = "Webhook endpoint",
                placeholder = "https://money-manager.meegonemad.qzz.io/api/ingest/sms",
                monospace = true
            )
            Spacer(Modifier.height(12.dp))
            AppTextField(
                value = apiKey,
                onValueChange = {
                    apiKey = it
                    repository.setForwardingApiKey(it)
                },
                label = "Webhook secret",
                monospace = true,
                visualTransformation = if (showSecret) {
                    VisualTransformation.None
                } else {
                    PasswordVisualTransformation()
                },
                trailingIcon = {
                    IconButton(onClick = { showSecret = !showSecret }) {
                        Icon(
                            imageVector = if (showSecret) {
                                Icons.Rounded.VisibilityOff
                            } else {
                                Icons.Rounded.Visibility
                            },
                            contentDescription = if (showSecret) "Hide secret" else "Show secret",
                            tint = colors.textTertiary,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
            )

            Spacer(Modifier.height(18.dp))
            if (isSendingTest) {
                InlineLoading(
                    progressColor = colors.accent,
                    label = "Sending a test message…"
                )
            } else {
                SecondaryButton(
                    text = "Send test message",
                    icon = Icons.Rounded.Send,
                    onClick = {
                        isSendingTest = true
                        testResult = null
                        scope.launch {
                            testResult = repository.sendTestForward()
                            isSendingTest = false
                        }
                    }
                )
            }

            testResult?.let { result ->
                Spacer(Modifier.height(12.dp))
                TestResultBanner(result = result)
            }

            Spacer(Modifier.height(22.dp))
            PrimaryButton(
                text = "Done",
                onClick = onDismiss
            )
        }
    }
}

@Composable
private fun TestResultBanner(result: ForwardResult) {
    val colors = MaterialTheme.appColors
    val tint = if (result.success) colors.success else colors.danger
    val soft = if (result.success) colors.successSoft else colors.dangerSoft
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = soft,
        border = BorderStroke(1.dp, tint.copy(alpha = 0.18f))
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = if (result.success) Icons.Rounded.CheckCircle else Icons.Rounded.ErrorOutline,
                contentDescription = null,
                tint = tint,
                modifier = Modifier.size(18.dp)
            )
            Spacer(Modifier.width(9.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = if (result.success) "Test delivered" else "Test failed",
                    style = MaterialTheme.typography.titleSmall,
                    color = tint
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    text = if (result.success) {
                        "Money Manager accepted your test message."
                    } else {
                        result.errorMessage ?: "The webhook didn't accept the request."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

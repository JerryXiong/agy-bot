package com.jerryxiong.agybot.ui.pairing

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.PairingUriParser
import com.jerryxiong.agybot.state.AgyBotStore
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.theme.AgyBrandMark
import com.jerryxiong.agybot.ui.theme.AgyTheme

@Composable
fun PairingScreen(
    uiState: AgyBotUiState,
    store: AgyBotStore,
    canDismiss: Boolean,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AgyTheme.colors
    var showScanner by remember { mutableStateOf(false) }
    var urlInput by remember { mutableStateOf("") }
    var codeInput by remember { mutableStateOf("") }
    var deviceInput by remember { mutableStateOf(AgyBotStore.defaultDeviceName()) }
    var parsedHostLabel by remember { mutableStateOf<String?>(null) }
    var localError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(uiState.incomingPairingUri) {
        val raw = uiState.incomingPairingUri ?: return@LaunchedEffect
        runCatching { PairingUriParser.parse(raw) }
            .onSuccess { parsed ->
                urlInput = parsed.baseUrl
                codeInput = parsed.code
                parsedHostLabel = parsed.hostName
                localError = null
                showScanner = false
            }
            .onFailure { err ->
                localError = err.message
            }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(colors.canvasBackground)
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (canDismiss) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
            ) {
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.close), tint = colors.textSecondary)
                }
            }
        } else {
            Spacer(modifier = Modifier.height(24.dp))
        }

        AgyBrandMark(size = 56.dp)
        Spacer(modifier = Modifier.height(14.dp))
        Text(
            text = stringResource(R.string.no_host_title),
            color = colors.textPrimary,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.no_host_subtitle),
            color = colors.textSecondary,
            fontSize = 13.5.sp,
            textAlign = TextAlign.Center,
            lineHeight = 19.sp,
        )

        Spacer(modifier = Modifier.height(18.dp))

        if (showScanner) {
            QrScannerBox(
                onQrScanned = { rawQr ->
                    runCatching { PairingUriParser.parse(rawQr) }
                        .onSuccess { parsed ->
                            urlInput = parsed.baseUrl
                            codeInput = parsed.code
                            parsedHostLabel = parsed.hostName
                            localError = null
                            showScanner = false
                            store.pairAndConnect(
                                rawUrl = parsed.baseUrl,
                                rawCode = parsed.code,
                                deviceName = deviceInput,
                                hostLabel = parsed.hostName,
                                onSuccess = onDismiss,
                            )
                        }
                        .onFailure { err ->
                            localError = err.message
                            showScanner = false
                        }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(250.dp),
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = stringResource(R.string.scan_qr_hint),
                color = colors.textSecondary,
                fontSize = 12.sp,
                textAlign = TextAlign.Center,
            )
            TextButton(onClick = { showScanner = false }) {
                Text(stringResource(R.string.manual_connect_toggle), color = colors.accent)
            }
        } else {
            OutlinedButton(
                onClick = { showScanner = true },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
            ) {
                Icon(Icons.Rounded.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.size(8.dp))
                Text(stringResource(R.string.scan_qr_title))
            }
        }

        val errorText = localError ?: uiState.pairingError
        if (!errorText.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = errorText,
                color = colors.danger,
                fontSize = 12.5.sp,
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.danger.copy(alpha = 0.1f), RoundedCornerShape(10.dp))
                    .border(1.dp, colors.danger.copy(alpha = 0.3f), RoundedCornerShape(10.dp))
                    .padding(10.dp),
            )
        }

        Spacer(modifier = Modifier.height(14.dp))

        OutlinedTextField(
            value = urlInput,
            onValueChange = { urlInput = it; localError = null },
            label = { Text(stringResource(R.string.pairing_url_label)) },
            placeholder = { Text(stringResource(R.string.pairing_url_placeholder)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
        )
        Spacer(modifier = Modifier.height(10.dp))

        OutlinedTextField(
            value = codeInput,
            onValueChange = { codeInput = it.uppercase(); localError = null },
            label = { Text(stringResource(R.string.pairing_code_label)) },
            placeholder = { Text(stringResource(R.string.pairing_code_placeholder)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
        )
        Spacer(modifier = Modifier.height(10.dp))

        OutlinedTextField(
            value = deviceInput,
            onValueChange = { deviceInput = it },
            label = { Text(stringResource(R.string.pairing_device_label)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
        )

        Spacer(modifier = Modifier.height(18.dp))

        Button(
            onClick = {
                localError = null
                store.pairAndConnect(
                    rawUrl = urlInput,
                    rawCode = codeInput,
                    deviceName = deviceInput,
                    hostLabel = parsedHostLabel,
                    onSuccess = onDismiss,
                )
            },
            enabled = !uiState.isPairing && urlInput.isNotBlank(),
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp),
            shape = RoundedCornerShape(12.dp),
        ) {
            if (uiState.isPairing) {
                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                Spacer(modifier = Modifier.size(8.dp))
            }
            Text(stringResource(R.string.confirm_pair_btn), fontWeight = FontWeight.SemiBold)
        }

        Spacer(modifier = Modifier.height(24.dp))
    }
}

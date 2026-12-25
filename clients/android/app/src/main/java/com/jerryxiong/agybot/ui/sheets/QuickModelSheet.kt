package com.jerryxiong.agybot.ui.sheets

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.AcpModelCatalog
import com.jerryxiong.agybot.data.api.AcpModelInfo
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.theme.AgyTheme
import kotlin.math.roundToInt

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuickModelSheetContent(
    uiState: AgyBotUiState,
    onSelectModel: (botId: String, engine: String, model: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = AgyTheme.colors
    val entity = uiState.selectedEntity ?: return

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = entity.name,
            color = colors.textPrimary,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold,
        )

        // Read-only Context Window meter
        entity.contextUsage?.takeIf { it.windowSize > 0 }?.let { ctx ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.elevatedSurface)
                    .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.read_only_context),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${formatTokens(ctx.used)} / ${formatTokens(ctx.windowSize)}",
                        color = colors.textPrimary,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "${ctx.percent.roundToInt()}%",
                        color = if (ctx.percent > 85.0) colors.warning else colors.accent,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                LinearProgressIndicator(
                    progress = { (ctx.percent / 100.0).toFloat().coerceIn(0f, 1f) },
                    color = if (ctx.percent > 85.0) colors.warning else colors.accent,
                    trackColor = colors.hairline,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(3.dp)),
                )
            }
        }

        // Active Local Tools preview (when using local OpenAI-compatible engine)
        if (!entity.isGroup && entity.isLocalEngine && uiState.localToolsCatalog != null) {
            val catalog = uiState.localToolsCatalog
            val activeTools = if (entity.sandbox) {
                catalog.readOnlyTools
            } else {
                catalog.readOnlyTools + catalog.writeTools
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.elevatedSurface)
                    .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.active_tools_section),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = if (entity.sandbox) {
                        stringResource(R.string.active_tools_sandbox_hint)
                    } else {
                        stringResource(R.string.active_tools_workspace_hint)
                    },
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    for (tool in activeTools) {
                        Text(
                            text = tool.name,
                            color = colors.accent,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(colors.accent.copy(alpha = 0.12f))
                                .padding(horizontal = 7.dp, vertical = 3.dp),
                        )
                    }
                }
            }
        }

        // Model Switcher (DM / Chief)
        if (!entity.isGroup) {
            val acpChoices = uiState.acpModels.ifEmpty {
                AcpModelCatalog.presets.map { AcpModelInfo(modelId = it.id, name = it.label) }
            }

            if (acpChoices.isNotEmpty()) {
                Text(
                    text = stringResource(R.string.acp_cloud_models),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
                ) {
                    acpChoices.forEachIndexed { idx, model ->
                        val selected = !entity.isLocalEngine && entity.model == model.modelId
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onSelectModel(entity.id, "acp", model.modelId)
                                    onDismiss()
                                }
                                .padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = model.displayLabel,
                                color = colors.textPrimary,
                                fontSize = 14.sp,
                                modifier = Modifier.weight(1f),
                            )
                            if (selected) {
                                Icon(Icons.Rounded.Check, contentDescription = null, tint = colors.accent, modifier = Modifier.size(18.dp))
                            }
                        }
                        if (idx < acpChoices.lastIndex) {
                            HorizontalDivider(color = colors.hairline)
                        }
                    }
                }
            }

            if (!entity.isChief && uiState.localModels.isNotEmpty()) {
                Text(
                    text = stringResource(R.string.local_openai_models),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
                ) {
                    uiState.localModels.forEachIndexed { idx, model ->
                        val selected = entity.isLocalEngine && entity.model == model.id
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onSelectModel(entity.id, "local", model.id)
                                    onDismiss()
                                }
                                .padding(horizontal = 14.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(text = model.displayName, color = colors.textPrimary, fontSize = 14.sp)
                                model.providerName?.takeIf { it.isNotBlank() }?.let { provider ->
                                    Text(text = provider, color = colors.textSecondary, fontSize = 11.5.sp)
                                }
                            }
                            if (selected) {
                                Icon(Icons.Rounded.Check, contentDescription = null, tint = colors.accent, modifier = Modifier.size(18.dp))
                            }
                        }
                        if (idx < uiState.localModels.lastIndex) {
                            HorizontalDivider(color = colors.hairline)
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp, bottom = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.LaptopMac, contentDescription = null, tint = colors.subtleText, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = stringResource(R.string.manage_on_mac_hint),
                color = colors.subtleText,
                fontSize = 12.sp,
            )
        }
    }
}

private fun formatTokens(count: Int): String = when {
    count >= 1_000_000 -> String.format("%.1fM", count / 1_000_000.0)
    count >= 1_000 -> "${count / 1_000}k"
    else -> count.toString()
}

package com.jerryxiong.agybot.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.ui.theme.AgyTheme
import com.jerryxiong.agybot.util.MarkdownBlock
import com.jerryxiong.agybot.util.MarkdownParser
import com.jerryxiong.agybot.util.SyntaxHighlighter
import kotlinx.coroutines.delay

@Composable
fun MarkdownContent(
    text: String,
    textColor: Color = AgyTheme.colors.textPrimary,
    onCopied: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val colors = AgyTheme.colors
    val blocks = remember(text) { MarkdownParser.parse(text) }

    SelectionContainer {
        Column(
            modifier = modifier,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            for (block in blocks) {
                when (block) {
                    is MarkdownBlock.Heading -> {
                        val sizeSp = when (block.level) {
                            1 -> 19.sp
                            2 -> 17.sp
                            3 -> 15.5.sp
                            else -> 14.5.sp
                        }
                        Text(
                            text = formatInlineMarkdown(block.text, colors.accent, colors.codeBackground),
                            color = textColor,
                            fontSize = sizeSp,
                            fontWeight = FontWeight.Bold,
                            lineHeight = (sizeSp.value + 5f).sp,
                        )
                    }

                    is MarkdownBlock.Paragraph -> {
                        Text(
                            text = formatInlineMarkdown(block.text, colors.accent, colors.codeBackground),
                            color = textColor,
                            fontSize = 15.sp,
                            lineHeight = 22.sp,
                        )
                    }

                    is MarkdownBlock.CodeBlock -> {
                        CodeBlockCard(
                            language = block.language,
                            code = block.code,
                            onCopied = onCopied,
                        )
                    }

                    is MarkdownBlock.Quote -> {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(IntrinsicSize.Min)
                                .clip(RoundedCornerShape(6.dp))
                                .background(colors.accent.copy(alpha = 0.08f)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .width(3.dp)
                                    .height(24.dp)
                                    .background(colors.accent)
                            )
                            Text(
                                text = formatInlineMarkdown(block.text, colors.accent, colors.codeBackground),
                                color = colors.textSecondary,
                                fontSize = 14.sp,
                                lineHeight = 20.sp,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            )
                        }
                    }

                    is MarkdownBlock.BulletList -> {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            block.items.forEachIndexed { idx, item ->
                                Row(modifier = Modifier.fillMaxWidth()) {
                                    Text(
                                        text = if (block.ordered) "${idx + 1}." else "•",
                                        color = colors.accent,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        modifier = Modifier.padding(end = 8.dp),
                                    )
                                    Text(
                                        text = formatInlineMarkdown(item, colors.accent, colors.codeBackground),
                                        color = textColor,
                                        fontSize = 15.sp,
                                        lineHeight = 21.5.sp,
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                        }
                    }

                    is MarkdownBlock.Table -> {
                        MarkdownTableCard(headers = block.headers, rows = block.rows)
                    }

                    MarkdownBlock.HorizontalRule -> {
                        HorizontalDivider(color = colors.hairline, modifier = Modifier.padding(vertical = 4.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun CodeBlockCard(
    language: String,
    code: String,
    onCopied: () -> Unit,
) {
    val colors = AgyTheme.colors
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }

    LaunchedEffect(copied) {
        if (copied) {
            delay(1600)
            copied = false
        }
    }

    val highlighted = remember(code, colors.isDark) {
        buildAnnotatedString {
            for (tok in SyntaxHighlighter.tokenize(code)) {
                withStyle(SpanStyle(color = colors.syntaxColor(tok.kind))) {
                    append(tok.text)
                }
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(colors.codeBackground)
            .border(1.dp, colors.hairline, RoundedCornerShape(10.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(colors.codeHeader)
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = language.ifBlank { "code" }.lowercase(),
                color = colors.textSecondary,
                fontSize = 11.5.sp,
                fontFamily = FontFamily.Monospace,
            )
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .clickable {
                        clipboard.setText(AnnotatedString(code))
                        copied = true
                        onCopied()
                    }
                    .padding(horizontal = 6.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    imageVector = if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                    contentDescription = stringResource(R.string.copy),
                    tint = if (copied) colors.success else colors.textSecondary,
                    modifier = Modifier.size(13.dp),
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = if (copied) stringResource(R.string.copied) else stringResource(R.string.copy),
                    color = if (copied) colors.success else colors.textSecondary,
                    fontSize = 11.5.sp,
                )
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(10.dp),
        ) {
            Text(
                text = highlighted,
                fontFamily = FontFamily.Monospace,
                fontSize = 13.sp,
                lineHeight = 19.sp,
            )
        }
    }
}

@Composable
private fun MarkdownTableCard(headers: List<String>, rows: List<List<String>>) {
    val colors = AgyTheme.colors
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .clip(RoundedCornerShape(8.dp))
            .border(1.dp, colors.hairline, RoundedCornerShape(8.dp))
            .background(colors.elevatedSurface),
    ) {
        Row(modifier = Modifier.background(colors.codeHeader)) {
            headers.forEach { cell ->
                Text(
                    text = cell,
                    color = colors.textPrimary,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 12.5.sp,
                    modifier = Modifier
                        .width(128.dp)
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                )
            }
        }
        rows.forEach { row ->
            HorizontalDivider(color = colors.hairline)
            Row {
                headers.indices.forEach { idx ->
                    Text(
                        text = row.getOrNull(idx).orEmpty(),
                        color = colors.textSecondary,
                        fontSize = 12.5.sp,
                        modifier = Modifier
                            .width(128.dp)
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}

private val inlineTokenRe = Regex(
    """(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~~[^~\n]+~~)|(\[([^\]\n]+)\]\(([^)\s]+)\))"""
)

fun formatInlineMarkdown(raw: String, accentColor: Color, codeBg: Color): AnnotatedString =
    buildAnnotatedString {
        var cursor = 0
        for (m in inlineTokenRe.findAll(raw)) {
            if (m.range.first > cursor) {
                append(raw.substring(cursor, m.range.first))
            }
            when {
                m.groups[1] != null -> {
                    withStyle(
                        SpanStyle(
                            fontFamily = FontFamily.Monospace,
                            background = codeBg,
                            color = accentColor,
                            fontSize = 13.5.sp,
                        )
                    ) {
                        append(m.value.removeSurrounding("`"))
                    }
                }
                m.groups[2] != null -> {
                    withStyle(SpanStyle(fontWeight = FontWeight.Bold)) {
                        append(m.value.removeSurrounding("**"))
                    }
                }
                m.groups[3] != null -> {
                    withStyle(SpanStyle(fontStyle = FontStyle.Italic)) {
                        append(m.value.removeSurrounding("*"))
                    }
                }
                m.groups[4] != null -> {
                    withStyle(SpanStyle(textDecoration = TextDecoration.LineThrough)) {
                        append(m.value.removeSurrounding("~~"))
                    }
                }
                m.groups[5] != null -> {
                    val label = m.groups[6]?.value.orEmpty()
                    withStyle(
                        SpanStyle(
                            color = accentColor,
                            textDecoration = TextDecoration.Underline,
                        )
                    ) {
                        append(label)
                    }
                }
            }
            cursor = m.range.last + 1
        }
        if (cursor < raw.length) {
            append(raw.substring(cursor))
        }
    }

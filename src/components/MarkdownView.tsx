import { Linking, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { parseMarkdown, type Inline } from '@/lib/markdown';
import { colors } from '@/theme';

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.type === 'bold' ? (
          <Text key={i} style={styles.bold}>
            {p.text}
          </Text>
        ) : p.type === 'link' ? (
          <Text key={i} style={styles.link} onPress={() => Linking.openURL(p.url)} accessibilityRole="link">
            {p.text}
          </Text>
        ) : (
          p.text
        )
      )}
    </>
  );
}

/** Shows an article body (the Markdown subset in src/lib/markdown.ts) with the app's own text components. */
export function MarkdownView({ source }: { source: string }) {
  return (
    <View style={styles.container}>
      {parseMarkdown(source).map((block, i) => {
        if (block.type === 'heading') {
          return (
            <Text key={i} style={[styles.heading, block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3]} accessibilityRole="header">
              <Inlines parts={block.content} />
            </Text>
          );
        }
        if (block.type === 'list') {
          return (
            <View key={i} style={styles.list}>
              {block.items.map((item, j) => (
                <View key={j} style={styles.item}>
                  <Text style={styles.body}>•</Text>
                  <Text style={[styles.body, styles.itemText]}>
                    <Inlines parts={item} />
                  </Text>
                </View>
              ))}
            </View>
          );
        }
        return (
          <Text key={i} style={styles.body}>
            <Inlines parts={block.content} />
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  body: { fontSize: 16, lineHeight: 26, color: colors.ink },
  bold: { fontWeight: '700' },
  link: { color: colors.primary, textDecorationLine: 'underline' },
  heading: { color: colors.primary, fontWeight: '700' },
  h1: { fontSize: 22, lineHeight: 32 },
  h2: { fontSize: 19, lineHeight: 28 },
  h3: { fontSize: 17, lineHeight: 26 },
  list: { gap: 6 },
  item: { flexDirection: 'row', gap: 8 },
  itemText: { flex: 1 },
});

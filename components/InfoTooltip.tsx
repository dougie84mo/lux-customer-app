import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, IconButton, Portal, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';

// The eye button: a small icon that opens an explanation in a dialog, in place
// of a description that is always on the page. Use it for a helper text of
// about five lines or fewer; a longer one goes in a dropdown (List.Accordion).
// Warnings, errors and consent wording stay on the page.
//
// It was a Paper Menu anchored to the icon. On Android the Menu misjudged its
// width next to a label and ran off the left edge, cutting the start of every
// line and covering the label (Doug, S23, 12/28). A dialog is centred inside
// the safe area, wraps at any text size and scrolls when the text is long.
//
// The same file lives in app/components (the business app); keep the two in step.
export function InfoTooltip({ title, text }: { title?: string; text: string }) {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        icon="eye-outline"
        size={18}
        onPress={() => setOpen(true)}
        accessibilityLabel={title ? `${t('actions.moreInfo')}: ${title}` : t('actions.moreInfo')}
        style={styles.btn}
      />
      <Portal>
        <Dialog visible={open} onDismiss={() => setOpen(false)} style={styles.dialog}>
          {title ? <Dialog.Title>{title}</Dialog.Title> : null}
          <Dialog.ScrollArea style={styles.scrollArea}>
            <ScrollView contentContainerStyle={styles.scroll}>
              <Text variant="bodyMedium">{text}</Text>
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setOpen(false)}>{t('actions.ok')}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}

// A label with its description behind the eye button. `variant` picks the text
// size (section title or the label of one setting).
export function InfoLabel({
  label,
  info,
  variant = 'titleMedium',
}: {
  label: string;
  info: string;
  variant?: 'titleMedium' | 'bodyMedium' | 'bodyLarge';
}) {
  return (
    <View style={styles.row}>
      <Text variant={variant} style={styles.label}>
        {label}
      </Text>
      <InfoTooltip title={label} text={info} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  // A long label wraps instead of pushing the eye icon off the row.
  label: { flexShrink: 1 },
  btn: { margin: 0 },
  dialog: { maxHeight: '80%' },
  scrollArea: { paddingHorizontal: 0 },
  scroll: { paddingHorizontal: 24, paddingVertical: 12 },
});

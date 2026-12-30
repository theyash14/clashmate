import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { colors, radius, type } from "./theme";

/** The search of a page, in its top bar; it has the keyboard as soon as it shows. */
export function SearchInput(props: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Input
      testID="search"
      autoFocus
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      placeholder={props.label}
      accessibilityLabel={props.label}
      value={props.value}
      onChange={(e) => props.onChange(e.value)}
      style={[
        type.bodyMedium,
        {
          flex: 1,
          minHeight: 48,
          paddingHorizontal: 16,
          borderRadius: radius.full,
          backgroundColor: colors().surface1,
          color: colors().textHigh,
          placeholderColor: colors().textLow,
          caretColor: colors().accent,
        },
      ]}
    />
  );
}

/** A number of up to two digits over its unit, kept within `max`. */
export function NumberField(props: { label: string; unit: string; value: number; max: number; onChange: (value: number) => void }) {
  const focused = signal(false);
  const text = signal(String(props.value));
  return (
    <View style={{ flex: 1, gap: 4, alignItems: "center" }}>
      <Input
        accessibilityLabel={props.label}
        value={text()}
        keyboardType="number-pad"
        maxLength={2}
        selectTextOnFocus
        onFocus={() => focused.set(true)}
        onBlur={() => {
          focused.set(false);
          text.set(String(props.value));
        }}
        onChange={(e) => {
          const digits = e.value.replace(/\D/g, "");
          const n = Math.min(props.max, Number(digits));
          text.set(digits && String(n));
          props.onChange(n);
        }}
        style={[
          type.headlineMedium,
          {
            alignSelf: "stretch",
            minHeight: 56,
            textAlign: "center",
            borderRadius: radius.lg,
            borderWidth: 2,
            borderColor: focused() ? colors().accent : colors().surface2,
            backgroundColor: colors().surface2,
            color: colors().textHigh,
            caretColor: colors().accent,
          },
        ]}
      />
      <Text style={[type.labelMedium, { color: focused() ? colors().accent : colors().textMedium }]}>{props.unit}</Text>
    </View>
  );
}

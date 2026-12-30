import { computed, List, safeArea, Text } from "nsh";
import { licenseTexts } from "./data";
import { gutter } from "./ui/layout";
import { SubPage } from "./ui/SubPage";
import { colors, type } from "./ui/theme";

/** The licenses of the open-source work in the app, each once under its name, with what it is for. */
export function LicensesScreen(props: { onBack: () => void }) {
  // By paragraph, so that the list draws only what is in view; the lines wrap to the screen.
  const rows = computed(() => {
    let last = "";
    return licenseTexts().flatMap(({ title, packages, text }, i) => {
      const heads = [
        { key: `${i}-title`, kind: "title" as const, text: title === last ? "" : title },
        { key: `${i}`, kind: "packages" as const, text: packages },
      ];
      last = title;
      return [
        ...heads,
        ...text
          .split(/\n\s*\n/)
          .map((p) => p.replace(/[-=*_]{5,}/g, "").replace(/\s+/g, " ").trim())
          .map((p, n) => ({ key: `${i}-${n}`, kind: "text" as const, text: p })),
      ].filter((r) => r.text);
    });
  });
  const look = { title: type.titleLarge, packages: type.titleSmall, text: type.bodySmall };
  const above = { title: 32, packages: 24, text: 8 };
  return (
    <SubPage title="Open-source licenses" onBack={props.onBack}>
      <List
        testID="licenses"
        each={rows()}
        keyExtractor={(r) => r.key}
        estimatedItemSize={64}
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: gutter(720), paddingBottom: 32 + safeArea().bottom }}
      >
        {(row) => (
          <Text
            role={row().kind === "text" ? undefined : "header"}
            style={[
              look[row().kind],
              { paddingTop: above[row().kind], color: row().kind === "text" ? colors().textMedium : colors().textHigh },
            ]}
          >
            {row().text}
          </Text>
        )}
      </List>
    </SubPage>
  );
}

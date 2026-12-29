import { computed, List, safeArea, Scroll, Text } from "nsh";
import { Group, SettingRow } from "./controls";
import { licenseTexts } from "./data";
import { SubPage } from "./SubPage";
import { colors, type } from "./theme";
import { gutter } from "./layout";

const PARTS = [
  { id: "lucide", title: "Lucide icons", detail: "ISC License, with MIT for the Feather icons" },
  { id: "geist", title: "Geist font", detail: "SIL Open Font License 1.1" },
  { id: "shadcn-nsh", title: "shadcn-nsh", detail: "MIT License" },
  { id: "libraries", title: "Libraries", detail: "Native Shell, QuickJS, SQLite and Rust libraries" },
];

/** The open-source work in the app; each opens its licenses. */
export function LicensesScreen(props: { onBack: () => void; onOpen: (id: string) => void }) {
  return (
    <SubPage title="Open-source licenses" onBack={props.onBack}>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: gutter(720), paddingTop: 8, paddingBottom: 32 + safeArea().bottom }}>
        <Group>
          <Each of={PARTS}>{(p) => <SettingRow title={p().title} detail={p().detail} onPress={() => props.onOpen(p().id)} />}</Each>
        </Group>
      </Scroll>
    </SubPage>
  );
}

/** The full texts of one part, each under what it is for. */
export function LicenseScreen(props: { id: string; onBack: () => void }) {
  const title = computed(() => PARTS.find((p) => p.id === props.id)?.title ?? "License");
  // By paragraph, so that the list draws only what is in view; the lines wrap to the screen.
  const rows = computed(() => {
    let last = "";
    return licenseTexts(props.id).flatMap(({ title, packages, text }, i) => {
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
    <SubPage title={title()} onBack={props.onBack}>
      <List
        testID="license"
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

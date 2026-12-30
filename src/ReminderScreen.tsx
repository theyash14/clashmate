import { safeArea, Scroll } from "nsh";
import { ReminderSettings } from "./ReminderSettings";
import { gutter } from "./ui/layout";
import { SubPage } from "./ui/SubPage";

/** What the bell opens. */
export function ReminderScreen(props: { onBack: () => void }) {
  return (
    <SubPage title="Notifications" onBack={props.onBack}>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: gutter(720), paddingTop: 8, paddingBottom: 24 + safeArea().bottom }}>
        <ReminderSettings />
      </Scroll>
    </SubPage>
  );
}

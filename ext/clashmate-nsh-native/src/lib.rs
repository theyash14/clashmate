//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `clashmate-nsh-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/clashmate-nsh-native.d.ts`.

mod catalog;
mod db;
mod history;
mod import;
mod legacy;
mod official;
mod player;
mod reminders;
mod upgrades;
mod village;

use nsh_core::prelude::*;
use upgrades::{Catalog, History, Licenses, Move, Official, Overview, PlayerData, Profiles, Reminders, Settings, Upgrades};

/// What the nshm exports to TSX, imported from `clashmate-nsh-native`.
#[native_module("clashmate-nsh-native")]
fn native(registry: &mut Registry) {
    registry
        .module::<Catalog>()
        .module::<PlayerData>()
        .module::<History>()
        .module::<Licenses>()
        .module::<Move>()
        .module::<Official>()
        .module::<Settings>()
        .module::<Profiles>()
        .module::<Reminders>()
        .module::<Overview>()
        .module::<Upgrades>();
}

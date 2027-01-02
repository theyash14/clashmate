//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `clashmate-core`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/clashmate-core.d.ts`.

mod backup;
mod boosts;
mod catalog;
mod db;
mod events;
mod history;
mod import;
mod legacy;
mod official;
mod player;
mod potions;
mod reminders;
mod upgrades;
mod village;

use nsh_core::prelude::*;
use upgrades::{Backup, Catalog, Events, GoldPass, History, Licenses, Move, Official, Overview, PlayerData, Profiles, Reminders, Settings, Upgrades};

/// What the nshm exports to TSX, imported from `clashmate-core`.
#[native_module("clashmate-core")]
fn native(registry: &mut Registry) {
    registry
        .module::<Backup>()
        .module::<Catalog>()
        .module::<PlayerData>()
        .module::<Events>()
        .module::<GoldPass>()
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

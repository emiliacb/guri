//! What note.rs calls, where there is no library to link: a note that is always empty. The desktop does not show it then.
macro_rules! empty {
    ($($name:ident($($given:ty),*) -> $answer:ty = $value:expr;)*) => { $(#[unsafe(no_mangle)] extern "C" fn $name($(_: $given),*) -> $answer { $value })* };
}

empty! {
    rubric_open(*const u8, usize) -> u64 = 1;
    rubric_close(u64) -> bool = true;
    rubric_size(u64) -> i64 = 0;
    rubric_read(u64, u32, *mut u8, usize) -> u32 = 1;
    rubric_insert(u64, *const u8, usize, *mut u32, usize) -> u32 = 0;
    rubric_replace(u64, u32, u32, *const u8, usize, *mut u32, usize) -> u32 = 0;
    rubric_select(u64, u32, u32, *mut u32, usize) -> u32 = 0;
    rubric_move(u64, u32, bool, bool, *mut u32, usize) -> u32 = 0;
    rubric_erase(u64, u32, bool, *mut u32, usize) -> u32 = 0;
    rubric_undo(u64, *mut u32, usize) -> u32 = 0;
    rubric_redo(u64, *mut u32, usize) -> u32 = 0;
    rubric_look(u64, u32, u32, u32, u32, *mut u32, usize) -> u32 = 0;
    rubric_look_in_cells(u64, u32, u32, u32, u32, *mut u32, usize) -> u32 = 0;
    rubric_cells(u64, u32, *mut u32, usize) -> u32 = 0;
    rubric_insert_in_cell(u64, *const u8, usize, *mut u32, usize) -> u32 = 0;
    rubric_erase_in_cell(u64, u32, bool, *mut u32, usize) -> u32 = 0;
    rubric_move_in_table(u64, u32, bool, bool, *mut u32, usize) -> u32 = 0;
    rubric_in_table(u64, u32, *mut u32, usize) -> u32 = 2;
    rubric_to_cell(u64, u32, u32, *mut u32, usize) -> u32 = 0;
    rubric_align(u64, *mut u32, usize) -> u32 = 0;
    rubric_enter(u64, *mut u32, usize) -> u32 = 0;
    rubric_link(u64, u32, *mut u32, usize) -> u32 = 0;
    rubric_wait(u64) -> u32 = 0;
    rubric_settle(u64, u32, *const u8, usize, *mut u32, usize) -> u32 = 0;
    rubric_format(u64, *const u8, usize, *mut u32, usize) -> u32 = 0;
    rubric_now(u64, *mut u32, usize) -> u32 = 0;
    rubric_styles(*mut u8, usize) -> u32 = 0;
    rubric_check(*const u8, usize, *mut u8, usize) -> u32 = 0;
    rubric_question(u64, *const u8, usize, *mut u8, usize) -> u32 = 0;
    rubric_card(u64, u32, *const u8, usize, *mut u8, usize) -> u32 = 0;
    rubric_pair(u64, u32, *const u8, usize, *mut u32, usize) -> u32 = 2;
    rubric_options(*const u8, usize) -> u32 = 0;
    rubric_choose(u64, *const u8, usize, *const u8, usize, *mut u32, usize) -> u32 = 0;
}

import { B } from '../components/brand/tokens.js';

export const actionLabels = {
  add_item: 'Item Added', edit_item: 'Item Edited', check_out: 'Checked Out', return: 'Returned', change_due: 'Due Date Changed',
  dispose: 'Disposed', restore_item: 'Item Restored', delete_item: 'Item Deleted', delete_supply: 'Supply Deleted', mark_repair: 'Sent to Repair', mark_repaired: 'Repair Complete',
  add_supply: 'Supply Added', edit_supply: 'Supply Edited', use_supply: 'Supply Used', restock: 'Restocked', set_count: 'Supply Counted',
  post_job: 'Job Posted', update_job: 'Job Updated', delete_job: 'Job Deleted',
  signup_job: 'Signed Up for Job', withdraw_job: 'Withdrew from Job', admin_remove_job: 'Removed from Job (Admin)',
  post_announcement: 'Announcement Posted', update_announcement: 'Announcement Updated', delete_announcement: 'Announcement Deleted',
  add_task: 'Task Created', update_task: 'Task Updated', complete_task: 'Task Completed', delete_task: 'Task Deleted',
  rename_entry: 'Renamed in Settings',
  create_template: 'Template Created', delete_template: 'Template Deleted',
};

export const actionIcons = {
  add_item: '➕', edit_item: '✏️', check_out: '📤', return: '↩️', change_due: '📅', dispose: '🗑️', restore_item: '↩️', delete_item: '🗑️', delete_supply: '🗑️',
  mark_repair: '🔧', mark_repaired: '✅', add_supply: '📋', edit_supply: '✏️',
  use_supply: '📉', restock: '📦', set_count: '🔢',
  post_job: '💼', update_job: '✏️', delete_job: '🗑️',
  signup_job: '✅', withdraw_job: '↩️', admin_remove_job: '🚫',
  post_announcement: '📢', update_announcement: '✏️', delete_announcement: '🗑️',
  add_task: '➕', update_task: '✏️', complete_task: '✅', delete_task: '🗑️',
  rename_entry: '✏️',
  create_template: '📋', delete_template: '🗑️',
};

export const actionColors = {
  add_item: B.teal, edit_item: B.navy, check_out: '#1A65C7', return: B.teal, change_due: B.navy,
  dispose: B.red, restore_item: B.teal, delete_item: B.red, delete_supply: B.red, mark_repair: '#96750E', mark_repaired: B.teal,
  add_supply: B.teal, edit_supply: B.navy, use_supply: '#96750E', restock: '#1A65C7', set_count: B.teal,
  post_job: '#16A34A', update_job: B.navy, delete_job: B.red,
  signup_job: B.teal, withdraw_job: '#96750E', admin_remove_job: B.red,
  post_announcement: '#7C3AED', update_announcement: B.navy, delete_announcement: B.red,
  add_task: B.teal, update_task: B.navy, complete_task: B.teal, delete_task: B.red,
  rename_entry: B.navy,
  create_template: B.navy, delete_template: B.red,
};

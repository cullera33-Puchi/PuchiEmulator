package main

// plantillaRyubing: su Config.json de fábrica (versión 73), en español, en la mano y sin sus preguntas ni avisos
const plantillaRyubing = `{
 "version": 73,
 "enable_file_log": true,
 "backend_threading": "Auto",
 "res_scale": 1,
 "res_scale_custom": 1,
 "max_anisotropy": -1,
 "aspect_ratio": "Fixed16x9",
 "anti_aliasing": "None",
 "scaling_filter": "Bilinear",
 "scaling_filter_level": 80,
 "graphics_shaders_dump_path": "",
 "logging_enable_debug": false,
 "logging_enable_stub": false,
 "logging_enable_info": true,
 "logging_enable_warn": true,
 "logging_enable_error": true,
 "logging_enable_trace": false,
 "logging_enable_guest": true,
 "logging_enable_fs_access_log": false,
 "logging_enable_net_log": false,
 "logging_enable_avalonia": false,
 "logging_filtered_classes": [],
 "logging_graphics_debug_level": "None",
 "system_language": "Spanish",
 "system_region": "Europe",
 "system_time_zone": "UTC",
 "system_time_offset": 0,
 "match_system_time": true,
 "use_input_global_config": false,
 "docked_mode": false,
 "enable_discord_integration": false,
 "check_updates_on_start": false,
 "update_checker_type": "Off",
 "focus_lost_action_type": "DoNothing",
 "show_confirm_exit": false,
 "ignore_applet": false,
 "skip_user_profiles": true,
 "remember_window_state": false,
 "show_title_bar": false,
 "enable_hardware_acceleration": true,
 "hide_cursor": "Always",
 "enable_vsync": true,
 "vsync_mode": 0,
 "enable_custom_vsync_interval": false,
 "custom_vsync_interval": 120,
 "enable_shader_cache": true,
 "enable_texture_recompression": false,
 "enable_macro_hle": true,
 "enable_color_space_passthrough": false,
 "enable_ptc": true,
 "enable_low_power_ptc": false,
 "tick_scalar": 200,
 "enable_internet_access": false,
 "enable_fs_integrity_checks": true,
 "fs_global_access_log_mode": 0,
 "audio_backend": "SDL3",
 "audio_volume": 1,
 "memory_manager_mode": "HostMappedUnsafe",
 "dram_size": 0,
 "ignore_missing_services": false,
 "gui_columns": {
  "fav_column": true,
  "icon_column": true,
  "app_column": true,
  "dev_column": true,
  "version_column": true,
  "ldn_info_column": true,
  "time_played_column": true,
  "last_played_column": true,
  "file_ext_column": true,
  "file_size_column": true,
  "path_column": true
 },
 "column_sort": {
  "sort_column_id": 0,
  "sort_ascending": false
 },
 "game_dirs": [],
 "autoload_dirs": [],
 "shown_file_types": {
  "nsp": true,
  "pfs0": true,
  "xci": true,
  "nca": true,
  "nro": true,
  "nso": true
 },
 "window_startup": {
  "window_size_width": 1280,
  "window_size_height": 760,
  "window_position_x": 0,
  "window_position_y": 0,
  "window_maximized": false
 },
 "language_code": "es_ES",
 "base_style": "Dark",
 "game_list_view_mode": 0,
 "show_names": true,
 "grid_size": 2,
 "application_sort": 0,
 "is_ascending_order": true,
 "start_fullscreen": true,
 "start_no_ui": false,
 "show_console": false,
 "enable_keyboard": false,
 "enable_mouse": false,
 "disable_input_when_out_of_focus": false,
 "hotkeys": {
  "toggle_vsync_mode": "F1",
  "screenshot": "Unbound",
  "show_ui": "F4",
  "pause": "Unbound",
  "toggle_mute": "F2",
  "res_scale_up": "Unbound",
  "res_scale_down": "Unbound",
  "volume_up": "Unbound",
  "volume_down": "Unbound",
  "custom_vsync_interval_increment": "Unbound",
  "custom_vsync_interval_decrement": "Unbound",
  "turbo_mode": "Unbound",
  "turbo_mode_while_held": false
 },
 "input_config": [],
 "player_input_assignments": [],
 "allow_duplicate_device_assignment": false,
 "rainbow_speed": 1,
 "graphics_backend": "Vulkan",
 "preferred_gpu": "",
 "multiplayer_mode": 0,
 "multiplayer_lan_interface_id": "0",
 "multiplayer_disable_p2p": false,
 "multiplayer_ldn_passphrase": "",
 "ldn_server": "",
 "use_hypervisor": true,
 "gclow_latency": false,
 "enable_gdb_stub": false,
 "gdb_stub_port": 55555,
 "debugger_suspend_on_start": false,
 "show_dirty_hacks": false,
 "dirty_hacks": [],
 "pause_emulation_while_scanning_amiibo": true
}`

// plantillaEden: lo que no es de fábrica. Lo demás lo pone él
const plantillaEden = `[Renderer]
use_vsync\default=false
use_vsync=2
scaling_filter\default=false
scaling_filter=1
[System]
language_index\default=false
language_index=5
region_index\default=false
region_index=2
use_docked_mode\default=false
use_docked_mode=0
[UI]
fullscreen\default=false
fullscreen=true
firstStart\default=false
firstStart=false
check_for_updates\default=false
check_for_updates=false
confirmStop\default=false
confirmStop=2
enable_discord_presence\default=false
enable_discord_presence=false
`

cmake_minimum_required(VERSION 3.25)

project(rgb_lib_bare CXX C)

find_package(cmake-bare REQUIRED PATHS node_modules/cmake-bare)

set(CMAKE_POSITION_INDEPENDENT_CODE ON)

bare_target(target)

# Create the bare module
add_bare_module(rgb_lib_bare)

# Android NDK sets -Wl,--no-undefined globally, which prevents js_* symbols
# from being left unresolved. These symbols are provided by bare-kit at runtime.
# Use --unresolved-symbols=ignore-all to override on Android.
#
# Segments are aligned to 16 KB so the addon loads on devices with 16 KB memory
# pages (Android 15+), as Google Play requires for 64-bit apps. NDK r27 still
# defaults to 4 KB; a 16 KB aligned library also loads on 4 KB devices.
if(target MATCHES "android")
  target_link_options(
    ${rgb_lib_bare}_module
    PRIVATE
      "-Wl,--unresolved-symbols=ignore-all"
      "-Wl,-z,max-page-size=16384"
      "-Wl,-z,common-page-size=16384"
  )
endif()

target_sources(
  ${rgb_lib_bare}
  PRIVATE
    binding.cc
)

target_include_directories(
  ${rgb_lib_bare}
  PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}"
)

# Link precompiled Rust static library for current target. npm install only
# downloads the prebuilt addons, so building from source needs the static
# libraries first.
set(rgblibcffi_path "${CMAKE_CURRENT_SOURCE_DIR}/lib/${target}/librgblibcffi.a")
if(NOT EXISTS "${rgblibcffi_path}")
  message(FATAL_ERROR
    "${rgblibcffi_path} not found. Download the static libraries with "
    "'RGB_LIB_BARE_STATIC=1 bash scripts/download-libs.sh' or build them with "
    "'bash scripts/build-ios.sh'.")
endif()

add_library(rgblibcffi STATIC IMPORTED)
set_target_properties(rgblibcffi PROPERTIES
  IMPORTED_LOCATION "${rgblibcffi_path}"
)

target_link_libraries(
  ${rgb_lib_bare}
  PRIVATE
    rgblibcffi
)

# Platform-specific system library linkage
if(target MATCHES "ios")
  target_link_libraries(
    ${rgb_lib_bare}
    PRIVATE
      "-framework Security"
      "-framework SystemConfiguration"
      "-framework CoreFoundation"
      "-lc++"
      "-lz"
      "-lsqlite3"
      "-lresolv"
  )
elseif(target MATCHES "darwin")
  target_link_libraries(
    ${rgb_lib_bare}
    PRIVATE
      "-framework Security"
      "-framework SystemConfiguration"
      "-framework CoreFoundation"
      "-lc++"
      "-lz"
      "-lsqlite3"
      "-lresolv"
  )
elseif(target MATCHES "android")
  target_link_libraries(
    ${rgb_lib_bare}
    PRIVATE
      "-llog"
      "-lz"
      "-ldl"
      "-lm"
  )
elseif(target MATCHES "linux")
  target_link_libraries(
    ${rgb_lib_bare}
    PRIVATE
      "-lpthread"
      "-ldl"
      "-lm"
      "-lz"
      "-lsqlite3"
  )
endif()

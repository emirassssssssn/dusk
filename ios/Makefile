TARGET := iphone:clang:latest:14.0
SDK = iPhoneOS16.5
ARCHS = arm64
INSTALL_TARGET_PROCESSES = Discord
THEOS_PACKAGE_SCHEME = rootless
FINALPACKAGE = 1
# Gradle passes the real versions, see build.gradle.kts
VERSION_CODE ?= 1.0.0
API_VERSION_CODE ?= 1.0.0

THEOS ?= $(HOME)/theos
export THEOS

include $(THEOS)/makefiles/common.mk

TWEAK_NAME = DuskcordTweak

DuskcordTweak_FILES = $(wildcard Sources/*.x Sources/*.xm Sources/*.m Sources/*.mm Sources/**/*.x Sources/**/*.xm Sources/**/*.m Sources/**/*.mm)
DuskcordTweak_CFLAGS = -fobjc-arc -DPACKAGE_VERSION='@"$(THEOS_PACKAGE_BASE_VERSION)"' -DVERSION_CODE='@"$(VERSION_CODE)"' -DAPI_VERSION_CODE='@"$(API_VERSION_CODE)"' -I$(THEOS_PROJECT_DIR)/Headers
DuskcordTweak_CCFLAGS = -std=c++17 -Wno-c++11-narrowing -I$(THEOS_PROJECT_DIR)/Headers
DuskcordTweak_FRAMEWORKS = Foundation UIKit CoreGraphics CoreText CoreFoundation UniformTypeIdentifiers
DuskcordTweak_LDFLAGS = -undefined dynamic_lookup -lz

ifneq ($(DUSKCORD_CORE_LIB),)
DuskcordTweak_LDFLAGS += -Wl,-force_load,$(DUSKCORD_CORE_LIB)
else
# The framework is static, so loading its binary is all that's needed
DuskcordTweak_LDFLAGS += -Wl,-force_load,$(DUSKCORD_CORE_FW)/DuskcordCore
endif

ifneq ($(DUSKCORD_BUNDLE_DIR),)
DuskcordTweak_LDFLAGS += -Wl,-sectcreate,__DATA,__vbundle,$(DUSKCORD_BUNDLE_DIR)/duskcord.bundle
DuskcordTweak_LDFLAGS += -Wl,-sectcreate,__DATA,__vmanifest,$(DUSKCORD_BUNDLE_DIR)/manifest.json
endif

include $(THEOS_MAKE_PATH)/tweak.mk

after-stage::
	$(ECHO_NOTHING)find $(THEOS_STAGING_DIR) -name ".DS_Store" -delete$(ECHO_END)
ifneq ($(DUSKCORD_BUNDLE_DIR),)
	$(ECHO_NOTHING)cp $(DUSKCORD_BUNDLE_DIR)/duskcord.bundle $(THEOS_STAGING_DIR)/Library/MobileSubstrate/DynamicLibraries/$(ECHO_END)
	$(ECHO_NOTHING)cp $(DUSKCORD_BUNDLE_DIR)/manifest.json $(THEOS_STAGING_DIR)/Library/MobileSubstrate/DynamicLibraries/duskcord.manifest.json$(ECHO_END)
	$(ECHO_NOTHING)mkdir -p $(THEOS_STAGING_DIR)/Library/MobileSubstrate/DynamicLibraries/DuskcordManifest.bundle$(ECHO_END)
	$(ECHO_NOTHING)cp $(DUSKCORD_BUNDLE_DIR)/manifest.json $(THEOS_STAGING_DIR)/Library/MobileSubstrate/DynamicLibraries/DuskcordManifest.bundle/duskcord.manifest.json$(ECHO_END)
endif

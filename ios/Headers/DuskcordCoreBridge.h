#pragma once

#import <Foundation/Foundation.h>

#import "DuskcordCore.h"

NS_ASSUME_NONNULL_BEGIN

#ifdef __cplusplus
extern "C" {
#endif

NSString *DuskcordCore_ConsumeString(char * _Nullable value);

NSString * _Nullable DuskcordCore_ConsumeStringOrNil(char * _Nullable value);

NSString *DuskcordCore_ConsumeError(char * _Nullable value);

char * _Nullable DuskcordCore_CopyCString(NSString * _Nullable value);

#ifdef __cplusplus
}
#endif

NS_ASSUME_NONNULL_END

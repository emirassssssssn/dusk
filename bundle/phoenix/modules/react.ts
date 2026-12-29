import React from 'react'
import JsxRuntime from 'react/jsx-runtime'
import { define } from '../metro/table'

/**
 * React itself. Discord's bundle has React inside, and Duskcord takes it from there. Here Duskcord brings React,
 * the same version, and the bundle finds it by its exports as always.
 */
export const ReactModuleId = define('react', () => React)

/** A copy, because Duskcord patches `jsx` and `jsxs` on the object it finds. */
export const JsxRuntimeExports = { ...JsxRuntime }

export const JsxRuntimeModuleId = define(
    'react/jsx-runtime',
    () => JsxRuntimeExports,
)

import React from "react";
import { createRoot } from "react-dom/client";

const hooks = {
  useState: React.useState,
  useEffect: React.useEffect,
  useMemo: React.useMemo,
  useCallback: React.useCallback,
  useRef: React.useRef,
  useReducer: React.useReducer,
  useContext: React.useContext,
  useId: React.useId,
};

Object.assign(globalThis, {
  React,
  ReactDOM: { createRoot },
  ...hooks,
});

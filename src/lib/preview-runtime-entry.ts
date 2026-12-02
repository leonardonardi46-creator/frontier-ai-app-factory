import React from "react";
import { createRoot } from "react-dom/client";

Object.assign(globalThis, {
  React,
  ReactDOM: { createRoot },
});

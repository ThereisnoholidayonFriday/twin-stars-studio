import React from "react";
import ReactDOM from "react-dom/client";
import Studio from "./workflow/Workspace";
import "./workflow/studio.css";
import "./workflow/ios-studio.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Studio />
  </React.StrictMode>,
);

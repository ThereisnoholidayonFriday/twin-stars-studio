import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import UpdateNotice from "./components/UpdateNotice";
import "./styles.css";
import "./apple-ui.css";
import "./browser-ios.css";
import "./browser-ios-surfaces.css";
import { initializeBrowserAppearance } from './browserAppearance';
initializeBrowserAppearance();
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
    <UpdateNotice />
  </React.StrictMode>,
);

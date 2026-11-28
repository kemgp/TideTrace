import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import App from "./App.jsx";
import RouteError from "./components/RouteError.jsx";
import "./index.css";
import "./responsive.css";
import "./ocean.css";

const router = createBrowserRouter([{ path: "*", element: <App />, errorElement: <RouteError /> }]);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);

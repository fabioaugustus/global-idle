import React, { useState } from "react";

interface Props {
  apiBase: string;
  onAuthenticated: (token: string) => void;
}

export const LoginScreen: React.FC<Props> = ({ apiBase, onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("111111");
  const [password, setPassword] = useState("tibia");
  const [charName, setCharName] = useState("");
  const [vocation, setVocation] = useState("Knight");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/login" : "/api/register";
      const body =
        mode === "login"
          ? { username, password }
          : { username, password, name: charName, vocation };
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError("Could not reach Go Game Server (is it running on 127.0.0.1:8080?)");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrapper">
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <img
          src="/assets/burnblade-ui/- Resources/swords.png"
          alt=""
          style={{ height: 42, filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.9))" }}
        />
        <span style={{ fontFamily: "Georgia, serif", fontSize: 34, fontWeight: 900, letterSpacing: 3, color: "#f3d082", textShadow: "0 3px 10px #000" }}>
          TIBIA IDLE
        </span>
      </div>
      <form onSubmit={submit} className="bb-login-box">
        <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
          <button
            type="button"
            className={`bb-btn ${mode === "login" ? "primary" : ""}`}
            style={{ flex: 1, padding: "5px 0" }}
            onClick={() => setMode("login")}
          >
            Login
          </button>
          <button
            type="button"
            className={`bb-btn ${mode === "register" ? "primary" : ""}`}
            style={{ flex: 1, padding: "5px 0" }}
            onClick={() => setMode("register")}
          >
            Create Account
          </button>
        </div>

        <input
          className="bb-login-input"
          placeholder="Account Name"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />

        <input
          className="bb-login-input"
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        {mode === "register" && (
          <>
            <input
              className="bb-login-input"
              placeholder="Character Name"
              value={charName}
              onChange={(e) => setCharName(e.target.value)}
              required
            />
            <select
              className="bb-login-input"
              style={{ cursor: "pointer" }}
              value={vocation}
              onChange={(e) => setVocation(e.target.value)}
            >
              <option value="Knight" style={{ background: "#1a1512" }}>Knight</option>
              <option value="Paladin" style={{ background: "#1a1512" }}>Paladin</option>
              <option value="Sorcerer" style={{ background: "#1a1512" }}>Sorcerer</option>
              <option value="Druid" style={{ background: "#1a1512" }}>Druid</option>
            </select>
          </>
        )}

        {error && <div style={{ color: "#f87171", fontSize: 11, textAlign: "center" }}>{error}</div>}

        <div className="bb-login-btn-wrap">
          <button type="submit" className="bb-login-btn" disabled={loading}>
            {loading ? "..." : mode === "login" ? "LOGIN" : "PLAY"}
          </button>
        </div>

        <div style={{ fontSize: 10, color: "#b4a38d", textAlign: "center" }}>
          Demo: <b style={{ color: "#fde68a" }}>111111</b> / <b style={{ color: "#fde68a" }}>tibia</b>
        </div>
      </form>
    </div>
  );
};

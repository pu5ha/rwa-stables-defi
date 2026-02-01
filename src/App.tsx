import { TVLRatioChart } from './components/TVLRatioChart'
import './App.css'

function App() {
  return (
    <div className="app">
      <header>
        <h1>RWA vs DeFi Dashboard</h1>
      </header>
      <main>
        <TVLRatioChart />
      </main>
    </div>
  )
}

export default App

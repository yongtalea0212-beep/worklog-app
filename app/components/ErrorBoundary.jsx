'use client'
// app/components/ErrorBoundary.jsx
import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary caught:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100dvh', display: 'flex', alignItems: 'center',
          justifyContent: 'center', flexDirection: 'column', gap: 16,
          background: 'radial-gradient(ellipse at 93% 0%, #dbeaff 0, transparent 44rem), linear-gradient(135deg, #edf2ff 0%, #f4f8fd 54%, #eff8fc 100%)',
          fontFamily:'inherit', padding: 24, textAlign: 'center',
        }}>
          <div style={{ width:52, height:52, borderRadius:16, background:'#fff', overflow:'hidden', boxShadow:'0 4px 20px rgba(49,92,224,0.35)' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand-logo.png" alt="StayScape" style={{ width:'100%', height:'100%', objectFit:'cover' }} />
          </div>
          <div style={{ fontSize:18, fontWeight:700, color:'#142443' }}>เกิดข้อผิดพลาด</div>
          <div style={{ fontSize:13, color:'#6d7e99', maxWidth:300 }}>
            {this.state.error?.message || 'Something went wrong'}
          </div>
          <button
            onClick={() => { this.setState({ hasError: false, error: null }); window.location.reload() }}
            style={{ padding:'10px 24px', background:'linear-gradient(135deg,#376fea,#3d59d8 75%,#635bdc)', border:'none', borderRadius:12, fontSize:14, color:'white', cursor:'pointer', fontFamily:'inherit', fontWeight:600, boxShadow:'0 4px 16px rgba(49,92,224,0.35)' }}>
            โหลดใหม่
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
